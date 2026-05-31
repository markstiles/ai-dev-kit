DOCS_DIR="<resolved docsDir>"
for f in colors.instructions.md spacing.instructions.md typography.instructions.md components.instructions.md; do
  if [ ! -f "$DOCS_DIR/$f" ]; then
    echo "MISSING: $DOCS_DIR/$f"
    exit 1
  fi
done
