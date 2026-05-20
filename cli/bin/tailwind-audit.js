#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

// ANSI color codes for terminal output
const colors = {
  reset: '\x1b[0m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  white: '\x1b[37m',
  gray: '\x1b[90m',
  bold: '\x1b[1m'
};

function colorize(color, text) {
  return `${colors[color]}${text}${colors.reset}`;
}

// Parse command line arguments
function parseArgs() {
  const args = process.argv.slice(2);
  const options = {
    src: 'headapps/nextjs-content-sdk/src/components',
    combinations: true,
    arbitrary: true,
    output: 'both',
    find: ''
  };

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--src':
        options.src = args[++i];
        break;
      case '--combinations':
        options.combinations = true;
        break;
      case '--arbitrary':
        options.arbitrary = true;
        break;
      case '--output':
        options.output = args[++i];
        break;
      case '--find':
        options.find = args[++i];
        break;
      case '--help':
        console.log(`
${colorize('bold', 'Tailwind CSS Audit Tool')}

${colorize('cyan', 'Usage:')}
  node tailwind-audit.js [options]

${colorize('cyan', 'Options:')}
  --src <path>        Source directory to analyze (default: headapps/nextjs-content-sdk/src/components)
  --combinations      Find commonly used class combinations (default: true)
  --arbitrary         Find arbitrary value classes (default: true)
  --output <format>   Output format: console, file, both (default: both)
  --find <class>      Find specific class usage
  --help              Show this help message

${colorize('cyan', 'Examples:')}
  node tailwind-audit.js --src src/components
  node tailwind-audit.js --find "bg-red-500"
  node tailwind-audit.js --output file
`);
        process.exit(0);
        break;
    }
  }

  return options;
}

// Extract Tailwind classes from file content
function extractTailwindClasses(content) {
  // Match className, class, and tw attributes
  const classRegex = /(?:className|class|tw)=["'`]([^"'`]*?)["'`]/g;
  const classes = [];
  let match;

  while ((match = classRegex.exec(content)) !== null) {
    const classString = match[1];
    // Split by whitespace and filter out empty strings
    const classList = classString.split(/\s+/).filter(c => c.length > 0);
    classes.push(...classList);
  }

  return classes;
}

// Check if a class is an arbitrary value class
function isArbitraryValue(className) {
  return /\[.*\]/.test(className);
}

// Check if a class is a VXA prefixed class
function isVXAClass(className) {
  return /^vxa-/.test(className);
}

// Get common Tailwind prefixes
function getTailwindPrefix(className) {
  const prefixes = [
    'bg-', 'text-', 'border-', 'p-', 'px-', 'py-', 'pt-', 'pb-', 'pl-', 'pr-',
    'm-', 'mx-', 'my-', 'mt-', 'mb-', 'ml-', 'mr-', 'w-', 'h-', 'max-w-',
    'max-h-', 'min-w-', 'min-h-', 'flex-', 'grid-', 'items-', 'justify-',
    'rounded-', 'shadow-', 'font-', 'text-', 'leading-', 'tracking-',
    'space-x-', 'space-y-', 'gap-', 'absolute', 'relative', 'fixed',
    'top-', 'bottom-', 'left-', 'right-', 'z-', 'opacity-', 'transform',
    'transition-', 'duration-', 'ease-', 'scale-', 'rotate-', 'translate-',
    'hover:', 'focus:', 'active:', 'disabled:', 'sm:', 'md:', 'lg:', 'xl:', '2xl:'
  ];

  for (const prefix of prefixes) {
    if (className.startsWith(prefix)) {
      return prefix;
    }
  }

  // Check for responsive prefixes
  if (/^(sm|md|lg|xl|2xl):/.test(className)) {
    const afterColon = className.split(':')[1];
    const basePrefix = getTailwindPrefix(afterColon);
    return className.split(':')[0] + ':' + basePrefix;
  }

  return 'other';
}

// Recursively find files with specific extensions
function findFiles(dir, extensions = ['.tsx', '.ts', '.jsx', '.js']) {
  const files = [];
  
  function walk(currentPath) {
    try {
      const entries = fs.readdirSync(currentPath, { withFileTypes: true });
      
      for (const entry of entries) {
        const fullPath = path.join(currentPath, entry.name);
        
        if (entry.isDirectory()) {
          // Skip node_modules and other common directories to ignore
          if (!['node_modules', '.git', 'dist', 'build', '.next'].includes(entry.name)) {
            walk(fullPath);
          }
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name);
          if (extensions.includes(ext)) {
            files.push(fullPath);
          }
        }
      }
    } catch (error) {
      // Silently skip directories we can't read
    }
  }
  
  walk(dir);
  return files;
}

// Analyze files and extract classes
function analyzeFiles(srcPath) {
  console.log(colorize('cyan', `\n🔍 Analyzing Tailwind classes in: ${srcPath}`));
  
  if (!fs.existsSync(srcPath)) {
    console.error(colorize('red', `❌ Source directory not found: ${srcPath}`));
    process.exit(1);
  }

  // Find all relevant files
  const files = findFiles(srcPath);

  if (files.length === 0) {
    console.log(colorize('yellow', '⚠️  No files found to analyze'));
    return { files: [], analysis: {} };
  }

  console.log(colorize('gray', `Found ${files.length} files to analyze\n`));

  const analysis = {
    totalClasses: 0,
    uniqueClasses: new Set(),
    classCounts: new Map(),
    arbitraryClasses: new Map(),
    vxaClasses: new Map(),
    commonCombinations: new Map(),
    prefixCounts: new Map(),
    fileStats: new Map()
  };

  // Analyze each file
  files.forEach(filePath => {
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const classes = extractTailwindClasses(content);
      
      analysis.fileStats.set(filePath, {
        classCount: classes.length,
        uniqueClasses: new Set(classes).size,
        classes: classes
      });

      classes.forEach(className => {
        analysis.totalClasses++;
        analysis.uniqueClasses.add(className);
        
        // Count class usage
        analysis.classCounts.set(className, (analysis.classCounts.get(className) || 0) + 1);
        
        // Check for arbitrary values
        if (isArbitraryValue(className)) {
          analysis.arbitraryClasses.set(className, (analysis.arbitraryClasses.get(className) || 0) + 1);
        }
        
        // Check for VXA classes
        if (isVXAClass(className)) {
          analysis.vxaClasses.set(className, (analysis.vxaClasses.get(className) || 0) + 1);
        }
        
        // Count prefixes
        const prefix = getTailwindPrefix(className);
        analysis.prefixCounts.set(prefix, (analysis.prefixCounts.get(prefix) || 0) + 1);
      });

    } catch (error) {
      console.error(colorize('red', `Error reading file ${filePath}: ${error.message}`));
    }
  });

  // Find common class combinations (classes that appear together frequently)
  files.forEach(filePath => {
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const classMatches = content.match(/(?:className|class|tw)=["'`]([^"'`]*?)["'`]/g);
      
      if (classMatches) {
        classMatches.forEach(match => {
          const classString = match.replace(/(?:className|class|tw)=["'`]([^"'`]*?)["'`]/, '$1');
          const classList = classString.split(/\s+/).filter(c => c.length > 0);
          
          if (classList.length > 1) {
            const combination = classList.sort().join(' ');
            analysis.commonCombinations.set(combination, (analysis.commonCombinations.get(combination) || 0) + 1);
          }
        });
      }
    } catch (error) {
      // Already handled above
    }
  });

  return { files, analysis };
}

// Generate report
function generateReport(files, analysis, options) {
  const report = [];
  
  report.push(colorize('bold', '📊 TAILWIND CSS AUDIT REPORT'));
  report.push('=' .repeat(50));
  report.push('');
  
  // Summary
  report.push(colorize('cyan', '📋 SUMMARY'));
  report.push(`Files analyzed: ${files.length}`);
  report.push(`Total classes found: ${analysis.totalClasses}`);
  report.push(`Unique classes: ${analysis.uniqueClasses.size}`);
  report.push(`VXA prefixed classes: ${analysis.vxaClasses.size}`);
  report.push(`Arbitrary value classes: ${analysis.arbitraryClasses.size}`);
  report.push('');

  // Most used classes
  report.push(colorize('cyan', '🔥 MOST USED CLASSES (Top 20)'));
  const sortedClasses = Array.from(analysis.classCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20);
    
  sortedClasses.forEach(([className, count], index) => {
    const isVXA = isVXAClass(className);
    const isArbitrary = isArbitraryValue(className);
    const prefix = isVXA ? colorize('magenta', '[VXA]') : 
                   isArbitrary ? colorize('yellow', '[ARB]') : '';
    report.push(`${(index + 1).toString().padStart(2)}. ${className.padEnd(25)} ${colorize('gray', count + ' uses')} ${prefix}`);
  });
  report.push('');

  // Prefix analysis
  if (options.combinations) {
    report.push(colorize('cyan', '📊 CLASS PREFIX ANALYSIS'));
    const sortedPrefixes = Array.from(analysis.prefixCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15);
      
    sortedPrefixes.forEach(([prefix, count]) => {
      report.push(`${prefix.padEnd(15)} ${colorize('gray', count + ' uses')}`);
    });
    report.push('');
  }

  // VXA classes
  if (analysis.vxaClasses.size > 0) {
    report.push(colorize('cyan', '🎨 VXA PREFIXED CLASSES'));
    const sortedVXA = Array.from(analysis.vxaClasses.entries())
      .sort((a, b) => b[1] - a[1]);
      
    sortedVXA.forEach(([className, count]) => {
      report.push(`${className.padEnd(30)} ${colorize('gray', count + ' uses')}`);
    });
    report.push('');
  }

  // Arbitrary value classes
  if (options.arbitrary && analysis.arbitraryClasses.size > 0) {
    report.push(colorize('cyan', '⚡ ARBITRARY VALUE CLASSES'));
    const sortedArbitrary = Array.from(analysis.arbitraryClasses.entries())
      .sort((a, b) => b[1] - a[1]);
      
    sortedArbitrary.forEach(([className, count]) => {
      report.push(`${className.padEnd(40)} ${colorize('gray', count + ' uses')}`);
    });
    report.push('');
  }

  // Common combinations
  if (options.combinations && analysis.commonCombinations.size > 0) {
    report.push(colorize('cyan', '🔗 COMMON CLASS COMBINATIONS (2+ uses)'));
    const sortedCombinations = Array.from(analysis.commonCombinations.entries())
      .filter(([, count]) => count >= 2)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15);
      
    sortedCombinations.forEach(([combination, count]) => {
      report.push(`${colorize('gray', count + 'x')} ${combination}`);
    });
    report.push('');
  }

  // File statistics
  report.push(colorize('cyan', '📁 FILE STATISTICS (Top 10 by class count)'));
  const sortedFiles = Array.from(analysis.fileStats.entries())
    .sort((a, b) => b[1].classCount - a[1].classCount)
    .slice(0, 10);
    
  sortedFiles.forEach(([filePath, stats]) => {
    const relativePath = path.relative(process.cwd(), filePath);
    report.push(`${stats.classCount.toString().padStart(3)} classes | ${stats.uniqueClasses.toString().padStart(3)} unique | ${relativePath}`);
  });
  report.push('');

  // Recommendations
  report.push(colorize('cyan', '💡 RECOMMENDATIONS'));
  
  if (analysis.arbitraryClasses.size > 10) {
    report.push(colorize('yellow', '⚠️  Consider creating utility classes for frequently used arbitrary values'));
  }
  
  const highUsageClasses = Array.from(analysis.classCounts.entries())
    .filter(([, count]) => count > 20);
  if (highUsageClasses.length > 0) {
    report.push(colorize('green', '✅ Good: Some classes are reused frequently (indicates consistent design)'));
  }
  
  if (analysis.uniqueClasses.size / analysis.totalClasses > 0.8) {
    report.push(colorize('yellow', '⚠️  High ratio of unique classes - consider design system consolidation'));
  }
  
  return report.join('\n');
}

// Find specific class usage
function findClassUsage(files, analysis, className) {
  console.log(colorize('cyan', `\n🔍 Searching for class: "${className}"`));
  
  const matchingFiles = [];
  
  files.forEach(filePath => {
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const classes = extractTailwindClasses(content);
      
      if (classes.includes(className)) {
        const lines = content.split('\n');
        const matches = [];
        
        lines.forEach((line, index) => {
          if (line.includes(className)) {
            matches.push({
              lineNumber: index + 1,
              line: line.trim()
            });
          }
        });
        
        if (matches.length > 0) {
          matchingFiles.push({
            filePath,
            matches
          });
        }
      }
    } catch (error) {
      // Handle error silently
    }
  });
  
  if (matchingFiles.length === 0) {
    console.log(colorize('yellow', `⚠️  Class "${className}" not found in any files`));
    return;
  }
  
  console.log(colorize('green', `✅ Found "${className}" in ${matchingFiles.length} file(s):\n`));
  
  matchingFiles.forEach(({ filePath, matches }) => {
    const relativePath = path.relative(process.cwd(), filePath);
    console.log(colorize('bold', relativePath));
    
    matches.forEach(({ lineNumber, line }) => {
      console.log(colorize('gray', `  Line ${lineNumber}: `) + line);
    });
    console.log('');
  });
}

// Save report to file
function saveReportToFile(report) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `tailwind-audit-${timestamp}.txt`;
  
  // Remove ANSI color codes for file output
  const cleanReport = report.replace(/\x1b\[[0-9;]*m/g, '');
  
  try {
    fs.writeFileSync(fileName, cleanReport);
    console.log(colorize('green', `\n✅ Report saved to: ${fileName}`));
  } catch (error) {
    console.error(colorize('red', `❌ Error saving report: ${error.message}`));
  }
}

// Main function
function main() {
  const options = parseArgs();
  
  console.log(colorize('bold', '🎨 Tailwind CSS Audit Tool'));
  console.log(colorize('gray', 'Analyzing your project\'s Tailwind usage patterns...\n'));
  
  const { files, analysis } = analyzeFiles(options.src);
  
  if (files.length === 0) {
    return;
  }
  
  // Handle specific class search
  if (options.find) {
    findClassUsage(files, analysis, options.find);
    return;
  }
  
  // Generate full report
  const report = generateReport(files, analysis, options);
  
  // Output based on options
  if (options.output === 'console' || options.output === 'both') {
    console.log(report);
  }
  
  if (options.output === 'file' || options.output === 'both') {
    saveReportToFile(report);
  }
}

// Handle errors gracefully
process.on('uncaughtException', (error) => {
  console.error(colorize('red', `❌ Unexpected error: ${error.message}`));
  process.exit(1);
});

// Run the script
main();