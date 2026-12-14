# Flexible Log Analyzer

![ScreenShot](./images/preview.gif)

A powerful VS Code extension for analyzing log files using configurable pattern matching rules. Define rules in VS Code settings, with existing YAML configurations available as a fallback.

## WIP extension

This is a work-in-progress (WIP) extension, and features may change as development continues. Please provide feedback and suggestions for improvement.

Feel free to open issues or contribute to the project on [GitHub](https://github.com/McCzarny/flexible-log-analyzer/issues). Share ideas, report bugs, or request new features to help shape the future of this extension.

## Features

- **Settings-first Configuration**: Define custom patterns and rules in VS Code settings with schema validation and IntelliSense
- **YAML Compatibility**: Existing `.logconfig` files remain supported when no settings configuration matches a file
- **Multi-level Pattern Matching**: Support for ERROR, WARNING, INFO, and FATAL severity levels
- **Enhanced Tree View**: Organized display of analysis results with file grouping
- **Minimap Integration**: Visual error markers in the VS Code minimap
- **Hierarchical Configuration**: Matching VS Code settings configurations take precedence; workspace and global YAML configurations remain fallbacks
- **Real-time Analysis**: Automatic analysis when files are opened or saved
- **Flexible Pattern Matching**: Regex-based pattern engine with customizable matchers
- **Automatic change of language mode to Log**: Based on the file content, the extension can automatically switch the language mode to "Log" for better syntax highlighting and analysis.
- **File paths Support**: File paths in log files are clickable if files exist.

## Extension Settings

This extension contributes the following settings:

- `flexible-log-analyzer.configurations`: Array of log configurations. Configure this in workspace or user settings; schema validation and IntelliSense are provided. Matching entries take precedence over YAML configurations.
- `flexible-log-analyzer.enableAutoAnalysis`: Enable/disable automatic analysis when files are opened or saved
- `flexible-log-analyzer.enableAutoAnalysisOnChange`: Enable automatic analysis when file content changes (default: true, may impact performance on large files)
- `flexible-log-analyzer.changeAnalysisDelay`: Delay in milliseconds before analyzing file changes for debouncing (default: 1000ms)
- `flexible-log-analyzer.analysisResultCacheSize`: Number of analysis results to cache for quick switching (default: 10)
- `flexible-log-analyzer.configWatchEnabled`: Watch for changes in .logconfig files and reload automatically
- `flexible-log-analyzer.showMinimapDecorations`: Show error and warning decorations in the minimap
- `flexible-log-analyzer.maxResultsPerFile`: Maximum number of analysis results to show per file (default: 1000)
- `flexible-log-analyzer.fileLinkCacheSize`: Maximum number of resolved file link paths to cache (default: 100, set to 0 to disable)
- `flexible-log-analyzer.enablePerformanceLogging`: Enable detailed performance logging for analysis operations

### Tree View and Caching Features

The extension provides a focused tree view with efficient caching:

1. **Active File Focus**: Shows analysis results only for the currently active/open file
2. **Smart Caching**: Maintains a configurable cache of recent analysis results for instant switching
3. **LRU Eviction**: Automatically removes oldest cached results when cache limit is reached

**Commands available in tree view:**

- `Clear Results`: Clear all cached analysis results
- `Refresh`: Manually refresh the tree view

### Auto-Analysis Features

The extension supports multiple auto-analysis modes:

1. **File Open/Save Analysis** (enabled by default): Automatically analyzes files when opened or saved
2. **Real-time Content Analysis** (opt-in): Analyzes files as you type or modify content with configurable debouncing
3. **Configuration Hot-reload**: Automatically re-analyzes files when `.logconfig` files are modified

To enable real-time analysis on file changes, set `enableAutoAnalysisOnChange` to `true` in your VS Code settings. The `changeAnalysisDelay` setting controls how long to wait after the last change before triggering analysis (default: 1 second).

### Performance and Usage Tips

- **Cache Size**: Adjust `analysisResultCacheSize` based on your workflow - larger values use more memory but provide faster switching
- **Real-time Analysis**: Enable cautiously on large files as it may impact editor responsiveness
- **Cache Management**: Use "Clear Results" command to free memory when needed

## Getting Started

1. **Open VS Code Settings**: Use the command palette (`Cmd+Shift+P`) and run "Preferences: Open Workspace Settings (JSON)" or "Preferences: Open User Settings (JSON)"
2. **Add a Configuration**: Define matchers under `flexible-log-analyzer.configurations`
3. **Analyze Your Logs**: Run "Analyze Current Log File" or open a supported log file for automatic analysis
4. **View Results**: Check the "Log Analysis Results" panel in the sidebar

Settings configurations are checked first. If none matches the file, the extension falls back to workspace `.logconfig/*.yaml` configurations and then the global `~/.logconfig` file. This lets you move rules into settings gradually without removing existing YAML files.

### Sample Configuration

```json
{
  "flexible-log-analyzer.configurations": [
    {
      "name": "Application logs",
      "filePatterns": ["*.log", "*.out"],
      "matchers": [
        {
          "name": "Error Detection",
          "type": "error",
          "pattern": "\\b(ERROR|Error)\\b",
          "severity": "high",
          "description": "Detects error messages",
          "minimap": true
        },
        {
          "name": "Warning Detection",
          "type": "warning",
          "pattern": "\\b(WARNING|Warning|WARN)\\b",
          "severity": "medium",
          "description": "Detects warning messages"
        }
      ]
    }
  ]
}
```

## Commands

- `Analyze Current Log File`: Analyze the currently open file
- `Clear Analysis Results`: Clear all analysis results
- `Open Log Configuration`: Open an existing configuration (workspace `.logconfig/*.yaml` or `~/.logconfig`)
- `Create Log Configuration`: Create a `.logconfig/example.yaml` template in a workspace folder
- `Toggle Minimap Decorations`: Enable or disable minimap decorations
- `Refresh`: Refresh the analysis tree view
