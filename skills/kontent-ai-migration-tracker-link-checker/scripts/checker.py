from __future__ import annotations

import json
import sys
import zipfile
from collections import OrderedDict
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, Iterable, List, Optional
from urllib.parse import urlparse
import xml.etree.ElementTree as ET


MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
PACKAGE_REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships"
NS = {"main": MAIN_NS, "rel": REL_NS, "pkg": PACKAGE_REL_NS}


@dataclass
class SheetInfo:
    name: str
    path: str


def excel_col_to_index(column: str) -> int:
    value = 0
    for character in column.upper():
        if not ("A" <= character <= "Z"):
            raise ValueError(f"Invalid Excel column: {column}")
        value = value * 26 + (ord(character) - ord("A") + 1)
    return value - 1


DEFAULT_KONTENT_COL = excel_col_to_index("E")
DEFAULT_SOURCE_COL = excel_col_to_index("F")


def normalize_cell_text(value: Optional[str]) -> str:
    if value is None:
        return ""
    return " ".join(str(value).split()).strip()


def extract_path(value: str) -> str:
    text = normalize_cell_text(value)
    if not text:
        return ""

    parsed = urlparse(text)
    path = parsed.path if parsed.scheme or parsed.netloc else text
    path = path.strip()

    if not path:
        return ""

    if not path.startswith("/"):
        path = "/" + path

    while "//" in path:
        path = path.replace("//", "/")

    if len(path) > 1 and path.endswith("/"):
        path = path[:-1]

    return path


def is_path_like(value: str) -> bool:
    text = normalize_cell_text(value)
    return text.startswith("/") or text.startswith("http://") or text.startswith("https://")


def normalize_kontent_path(value: str, locale_code: str = "") -> str:
    path = extract_path(value)
    if not path:
        return ""

    parts = [part for part in path.split("/") if part]
    if parts and parts[0].lower() == "master":
        parts = parts[1:]

    locale_token = locale_code.strip().lower()
    if locale_token and parts and parts[0].lower() == locale_token:
        parts = parts[1:]

    normalized = "/" + "/".join(parts) if parts else "/"
    return normalized[:-1] if len(normalized) > 1 and normalized.endswith("/") else normalized


def normalize_source_path(value: str, locale_code: str) -> str:
    path = extract_path(value)
    if not path:
        return ""

    parts = [part for part in path.split("/") if part]
    locale_token = locale_code.strip().lower()

    if parts and parts[0].lower() == locale_token:
        parts = parts[1:]

    normalized = "/" + "/".join(parts) if parts else "/"
    return normalized[:-1] if len(normalized) > 1 and normalized.endswith("/") else normalized


def infer_locale_prefix(rows: Iterable[List[str]]) -> str:
    for row in rows:
        for index in (DEFAULT_SOURCE_COL, DEFAULT_KONTENT_COL):
            cell_value = safe_get(row, index)
            if not is_path_like(cell_value):
                continue

            path = extract_path(cell_value)
            parts = [part for part in path.split("/") if part]
            if not parts:
                continue

            first = parts[0].lower()
            if first == "master":
                continue

            return first

    return ""


def get_relationship_target(archive: zipfile.ZipFile, rels_path: str, rel_id: str) -> str:
    rels_root = ET.fromstring(archive.read(rels_path))
    for relationship in rels_root.findall("pkg:Relationship", NS):
        if relationship.attrib.get("Id") == rel_id:
            target = relationship.attrib["Target"]
            if target.startswith("/"):
                return target.lstrip("/")

            parent = Path(rels_path).parent
            if parent.name == "_rels":
                parent = parent.parent
            return str((parent / target).as_posix())
    raise KeyError(f"Relationship '{rel_id}' not found in {rels_path}")


def load_shared_strings(archive: zipfile.ZipFile) -> List[str]:
    try:
        xml_bytes = archive.read("xl/sharedStrings.xml")
    except KeyError:
        return []

    root = ET.fromstring(xml_bytes)
    values: List[str] = []
    for item in root.findall("main:si", NS):
        text_parts = [node.text or "" for node in item.findall(".//main:t", NS)]
        values.append("".join(text_parts))
    return values


def load_sheets(archive: zipfile.ZipFile) -> List[SheetInfo]:
    workbook_root = ET.fromstring(archive.read("xl/workbook.xml"))
    sheets_root = workbook_root.find("main:sheets", NS)
    if sheets_root is None:
        return []

    sheet_infos: List[SheetInfo] = []
    for sheet in sheets_root.findall("main:sheet", NS):
        name = sheet.attrib.get("name", "")
        rel_id = sheet.attrib.get(f"{{{REL_NS}}}id")
        if not rel_id:
            continue
        target = get_relationship_target(archive, "xl/_rels/workbook.xml.rels", rel_id)
        sheet_infos.append(SheetInfo(name=name, path=target))
    return sheet_infos


def cell_value(cell: ET.Element, shared_strings: List[str]) -> str:
    cell_type = cell.attrib.get("t")
    if cell_type == "inlineStr":
        return "".join(node.text or "" for node in cell.findall("main:is/main:t", NS))

    value_node = cell.find("main:v", NS)
    if value_node is None or value_node.text is None:
        return ""

    raw_value = value_node.text
    if cell_type == "s":
        try:
            return shared_strings[int(raw_value)]
        except (ValueError, IndexError):
            return ""

    return raw_value


def row_to_values(row: ET.Element, shared_strings: List[str]) -> List[str]:
    values: Dict[int, str] = {}
    max_index = -1

    for cell in row.findall("main:c", NS):
        reference = cell.attrib.get("r", "")
        column_letters = "".join(character for character in reference if character.isalpha())
        if not column_letters:
            continue
        index = excel_col_to_index(column_letters)
        max_index = max(max_index, index)
        values[index] = cell_value(cell, shared_strings)

    if max_index < 0:
        return []

    return [values.get(index, "") for index in range(max_index + 1)]


def load_sheet_rows(archive: zipfile.ZipFile, sheet_path: str, shared_strings: List[str]) -> List[List[str]]:
    root = ET.fromstring(archive.read(sheet_path))
    rows = root.findall("main:sheetData/main:row", NS)
    return [row_to_values(row, shared_strings) for row in rows]


def safe_get(row: List[str], index: int) -> str:
    return normalize_cell_text(row[index]) if index < len(row) else ""


def find_column_index(header_row: List[str], candidate_names: Iterable[str], fallback: int) -> int:
    normalized_candidates = {name.strip().lower() for name in candidate_names}
    for index, value in enumerate(header_row):
        if normalize_cell_text(value).lower() in normalized_candidates:
            return index
    return fallback


def looks_like_path_row(kontent_url: str, source_url: str) -> bool:
    return is_path_like(kontent_url) or is_path_like(source_url)


def build_master_paths(rows: Iterable[List[str]]) -> OrderedDict[str, Dict[str, object]]:
    paths: OrderedDict[str, Dict[str, object]] = OrderedDict()
    if not rows:
        return paths

    header_row = rows[0]
    kontent_col = find_column_index(header_row, ["URL", "Kontent URL"], 9)

    for row_number, row in enumerate(rows[1:], start=2):
        kontent_url = safe_get(row, kontent_col)
        normalized = normalize_kontent_path(kontent_url)
        if not normalized:
            continue
        paths.setdefault(
            normalized,
            {
                "row": row_number,
                "kontentUrl": kontent_url,
                "normalizedKontentPath": normalized,
            },
        )

    return paths


def analyze_locale_sheet(sheet_name: str, rows: Iterable[List[str]], master_paths: Dict[str, Dict[str, object]]) -> Dict[str, object]:
    locale_code = infer_locale_prefix(rows) or sheet_name.strip()
    renamed: List[Dict[str, object]] = []
    net_new: List[Dict[str, object]] = []
    total_rows = 0
    rows_with_kontent = 0
    rows_with_source = 0

    for row_number, row in enumerate(rows, start=1):
        kontent_url = safe_get(row, DEFAULT_KONTENT_COL)
        source_url = safe_get(row, DEFAULT_SOURCE_COL)

        if not looks_like_path_row(kontent_url, source_url):
            continue

        normalized_kontent = normalize_kontent_path(kontent_url, locale_code)
        normalized_source = normalize_source_path(source_url, locale_code)

        if not kontent_url and not source_url:
            continue

        total_rows += 1

        if normalized_kontent:
            rows_with_kontent += 1
            if normalized_kontent not in master_paths:
                net_new.append(
                    {
                        "row": row_number,
                        "kontentUrl": kontent_url,
                        "normalizedKontentPath": normalized_kontent,
                    }
                )

        if normalized_source:
            rows_with_source += 1

        if normalized_kontent and normalized_source and normalized_kontent != normalized_source:
            renamed.append(
                {
                    "row": row_number,
                    "kontentUrl": kontent_url,
                    "sourceUrl": source_url,
                    "normalizedKontentPath": normalized_kontent,
                    "normalizedSourcePath": normalized_source,
                }
            )

    return {
        "derivedLocalePrefix": locale_code,
        "totalRows": total_rows,
        "rowsWithKontentUrl": rows_with_kontent,
        "rowsWithSourceUrl": rows_with_source,
        "netNewPages": len(net_new),
        "renamedPaths": len(renamed),
        "netNew": net_new,
        "renamed": renamed,
    }


def build_rename_analysis(locales: Dict[str, Dict[str, object]]) -> Dict[str, object]:
    grouped: "OrderedDict[str, Dict[str, object]]" = OrderedDict()

    for locale_name, locale_details in locales.items():
        for renamed in locale_details.get("renamed", []):
            source_path = renamed.get("normalizedSourcePath", "")
            target_path = renamed.get("normalizedKontentPath", "")
            if not source_path or not target_path:
                continue

            if source_path not in grouped:
                grouped[source_path] = {
                    "targets": OrderedDict(),
                    "occurrences": [],
                }

            if target_path not in grouped[source_path]["targets"]:
                grouped[source_path]["targets"][target_path] = []

            grouped[source_path]["targets"][target_path].append(locale_name)
            grouped[source_path]["occurrences"].append(
                {
                    "locale": locale_name,
                    "row": renamed.get("row"),
                    "from": source_path,
                    "to": target_path,
                }
            )

    conflicts = []
    safe_path_remappings = []

    for source_path, details in grouped.items():
        targets = details["targets"]
        if len(targets) > 1:
            conflicts.append(
                {
                    "from": source_path,
                    "targets": [
                        {
                            "to": target_path,
                            "locales": locale_names,
                        }
                        for target_path, locale_names in targets.items()
                    ],
                    "occurrences": details["occurrences"],
                }
            )
            continue

        target_path, locale_names = next(iter(targets.items()))
        safe_path_remappings.append(
            {
                "from": source_path,
                "to": target_path,
                "locales": locale_names,
                "occurrences": len(details["occurrences"]),
            }
        )

    return {
        "totalUniqueRenamedSourcePaths": len(grouped),
        "conflictCount": len(conflicts),
        "safeMappingCount": len(safe_path_remappings),
        "conflicts": conflicts,
        "safePathRemappings": safe_path_remappings,
    }


def main() -> int:
    if len(sys.argv) < 2:
        print(
            "Usage: python .github/skills/kontent-ai-migration-tracker-link-checker/scripts/checker.py "
            "<workbookPath> [outputReportPath]",
            file=sys.stderr,
        )
        return 1

    workbook_path = Path(sys.argv[1]).resolve()
    if not workbook_path.exists():
        print(f"Error: workbook not found: {workbook_path}", file=sys.stderr)
        return 1

    output_path = (
        Path(sys.argv[2]).resolve()
        if len(sys.argv) > 2
        else workbook_path.with_name(f"{workbook_path.stem}.link-check-report.json")
    )

    with zipfile.ZipFile(workbook_path) as archive:
        shared_strings = load_shared_strings(archive)
        sheets = load_sheets(archive)
        if not sheets:
            print("Error: no sheets found in workbook", file=sys.stderr)
            return 1

        master_sheet = next((sheet for sheet in sheets if sheet.name.strip().lower() == "master"), None)
        if master_sheet is None:
            print("Error: workbook does not contain a 'master' sheet", file=sys.stderr)
            return 1

        master_rows = load_sheet_rows(archive, master_sheet.path, shared_strings)
        master_paths = build_master_paths(master_rows)

        locales: Dict[str, Dict[str, object]] = OrderedDict()
        for sheet in sheets:
            if sheet.name.strip().lower() == "master":
                continue

            locale_rows = load_sheet_rows(archive, sheet.path, shared_strings)
            locales[sheet.name] = analyze_locale_sheet(sheet.name, locale_rows, master_paths)

    report = {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "workbook": workbook_path.name,
        "masterSheet": master_sheet.name,
        "master": {
            "totalRows": len(master_rows),
            "uniqueKontentPaths": len(master_paths),
        },
        "locales": locales,
    }

    report["renameAnalysis"] = build_rename_analysis(locales)

    output_path.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print(f"Report written to {output_path}")
    for locale_name, details in locales.items():
        print(
            f"{locale_name}: netNewPages={details['netNewPages']}, renamedPaths={details['renamedPaths']}, totalRows={details['totalRows']}"
        )
    print(
        "renameAnalysis: "
        f"conflicts={report['renameAnalysis']['conflictCount']}, "
        f"safeMappings={report['renameAnalysis']['safeMappingCount']}"
    )

    return 0


if __name__ == "__main__":
    raise SystemExit(main())