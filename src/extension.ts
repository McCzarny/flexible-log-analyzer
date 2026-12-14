// The module 'vscode' contains the VS Code extensibility API
// Import the module and reference it with the alias vscode in your code below
import * as vscode from "vscode";
import * as path from "path";
import {
  getChangeAnalysisDelay,
  shouldAnalyzeOnChange,
  shouldAutoAnalyze,
} from "./analysis/autoAnalysis";
import { ConfigManager } from "./config/configManager";
import {
  ConfigurationFileEntry,
  createConfigurationTemplate,
  listConfigurationFiles,
} from "./config/configFiles";
import { PatternMatcher } from "./analysis/patternMatcher";
import { EnhancedTreeView } from "./ui/enhancedTreeView";
import { MinimapDecorationService } from "./ui/minimapDecorations";
import { PerformanceLogger } from "./utils/performanceLogger";

let configManager: ConfigManager;
let patternMatcher: PatternMatcher;
let enhancedTreeView: EnhancedTreeView;
let minimapService: MinimapDecorationService;
let treeView: vscode.TreeView<any>;
let outputChannel: vscode.OutputChannel;
let performanceLogger: PerformanceLogger;

// Deduplication mechanism to prevent double analysis
const analysisInProgress = new Map<string, boolean>();

// Per-file change tracking for debounced analysis
const changeTimeouts = new Map<string, NodeJS.Timeout>();
const lastAnalysisTime = new Map<string, number>();
const FORCED_ANALYSIS_INTERVAL = 5000; // Force analysis every 5 seconds for frequently changing files

// this method is called when your extension is activated
// your extension is activated the very first time the command is executed
export async function activate(context: vscode.ExtensionContext) {
  // Create shared output channel
  outputChannel = vscode.window.createOutputChannel("Flexible Log Analyzer");
  context.subscriptions.push(outputChannel);

  // Initialize performance logger
  performanceLogger = new PerformanceLogger(outputChannel);

  try {
    // Initialize the new configuration-driven system
    await initializeConfigurationSystem(context);

    // React to configuration file create/change/delete events
    setupConfigurationChangeHandling(context);

    // Register commands
    registerCommands(context);

    // Set up tree view
    setupTreeView(context);

    // Set up file watchers and auto-analysis
    setupFileWatchers(context);

    // Set up file link click handling
    setupFileLinkHandling(context);

    outputChannel.appendLine(
      "Flexible Log Analyzer: Configuration system initialized successfully",
    );
  } catch (error) {
    outputChannel.appendLine(
      `Failed to initialize Flexible Log Analyzer: ${error}`,
    );
    vscode.window.showErrorMessage(
      `Failed to initialize Flexible Log Analyzer: ${error}`,
    );
  }
}

async function initializeConfigurationSystem(
  context: vscode.ExtensionContext,
): Promise<void> {
  // Initialize configuration manager with shared output channel
  configManager = new ConfigManager(outputChannel);
  await configManager.initialize();

  // Initialize pattern matcher with shared output channel
  patternMatcher = new PatternMatcher(outputChannel);

  // Initialize enhanced tree view
  enhancedTreeView = new EnhancedTreeView(context);

  // Initialize minimap decoration service
  minimapService = new MinimapDecorationService(outputChannel);
}

function registerCommands(context: vscode.ExtensionContext): void {
  // Configuration-driven analysis commands
  const analyzeCurrentFileCommand = vscode.commands.registerCommand(
    "flexible-log-analyzer.analyzeCurrentFile",
    async () => {
      await analyzeCurrentFile();
    },
  );
  context.subscriptions.push(analyzeCurrentFileCommand);

  // Configuration management commands
  const openConfigCommand = vscode.commands.registerCommand(
    "flexible-log-analyzer.openConfiguration",
    async () => {
      await openConfigurationFile();
    },
  );
  context.subscriptions.push(openConfigCommand);

  const createConfigCommand = vscode.commands.registerCommand(
    "flexible-log-analyzer.createConfiguration",
    async () => {
      await createConfigurationFile();
    },
  );
  context.subscriptions.push(createConfigCommand);

  // Minimap toggle command
  const toggleMinimapCommand = vscode.commands.registerCommand(
    "flexible-log-analyzer.toggleMinimap",
    async () => {
      await toggleMinimapDecorations();
    },
  );
  context.subscriptions.push(toggleMinimapCommand);
}

function setupConfigurationChangeHandling(
  context: vscode.ExtensionContext,
): void {
  const configurationChangeListener = configManager.onDidChangeConfig(
    async (event) => {
      outputChannel.appendLine(`Configuration ${event.kind}: ${event.path}`);
      if (event.error) {
        outputChannel.appendLine(
          `Configuration reload failed for ${event.path}: ${event.error}`,
        );
      }

      // Drop results and decorations that depend on the changed configuration.
      if (event.kind === "settings") {
        enhancedTreeView.clearResults();
        minimapService.clearAllDecorations();
      } else {
        const invalidatedFiles = enhancedTreeView.invalidateCacheForConfigPath(
          event.path,
        );
        for (const filePath of invalidatedFiles) {
          minimapService.clearDecorationsForFile(filePath);
        }
      }
      patternMatcher.invalidateConfigurationCache();

      // Re-analyse the active file so the matcher, tree view and minimap use
      // the freshly loaded configuration.
      const activeEditor = vscode.window.activeTextEditor;
      if (activeEditor && shouldAutoAnalyze(activeEditor.document)) {
        await analyzeDocument(activeEditor.document);
      }
      minimapService.refreshActiveEditor();
    },
  );

  context.subscriptions.push(configurationChangeListener);
}

function setupTreeView(context: vscode.ExtensionContext): void {
  treeView = vscode.window.createTreeView("flexible-log-analyzer-view", {
    treeDataProvider: enhancedTreeView,
    showCollapseAll: true,
    canSelectMany: false,
  });

  // Pass the tree view reference to enable badge updates
  enhancedTreeView.setTreeView(treeView);

  context.subscriptions.push(treeView);
}

function setupFileLinkHandling(context: vscode.ExtensionContext): void {
  // Register DefinitionProvider for file links - provides "Go to Definition" functionality
  const fileLinkProvider = patternMatcher.getFileLinkProvider();
  const definitionProvider = vscode.languages.registerDefinitionProvider(
    "*",
    fileLinkProvider,
  );

  context.subscriptions.push(definitionProvider);

  outputChannel.appendLine(
    "File link DefinitionProvider registered - use F12 or Ctrl+Click on file paths to navigate",
  );
}

function setupFileWatchers(context: vscode.ExtensionContext): void {
  // Auto-analyze when log files are opened
  const onDidOpenTextDocument = vscode.workspace.onDidOpenTextDocument(
    async (document) => {
      // Ignore anything that is not a file
      if (document.uri.scheme !== "file") {
        return;
      }

      const fileName = document.fileName.split("/").pop() || document.fileName;
      const timestamp = new Date().toISOString();
      outputChannel.appendLine(
        `[DEBUG ${timestamp}] onDidOpenTextDocument fired for: ${fileName}`,
      );
      if (shouldAutoAnalyze(document)) {
        outputChannel.appendLine(
          `[DEBUG ${timestamp}] Triggering analysis from onDidOpenTextDocument for: ${fileName}`,
        );
        await analyzeDocument(document);
      }
    },
  );
  context.subscriptions.push(onDidOpenTextDocument);

  // Auto-analyze when log files are saved
  const onDidSaveTextDocument = vscode.workspace.onDidSaveTextDocument(
    async (document) => {
      const fileName = document.fileName.split("/").pop() || document.fileName;
      const timestamp = new Date().toISOString();
      outputChannel.appendLine(
        `[DEBUG ${timestamp}] onDidSaveTextDocument fired for: ${fileName}`,
      );
      if (shouldAutoAnalyze(document)) {
        outputChannel.appendLine(
          `[DEBUG ${timestamp}] Triggering analysis from onDidSaveTextDocument for: ${fileName}`,
        );
        await analyzeDocument(document);
      }
    },
  );
  context.subscriptions.push(onDidSaveTextDocument);

  // Auto-analyze when file content changes (with per-file debouncing)
  const onDidChangeTextDocument = vscode.workspace.onDidChangeTextDocument(
    (event) => {
      const document = event.document;
      const filePath = document.fileName;

      if (shouldAutoAnalyze(document) && shouldAnalyzeOnChange()) {
        const now = Date.now();
        const lastChange = lastAnalysisTime.get(filePath) || 0;
        const timeSinceLastChange = now - lastChange;

        // Clear existing timeout for this specific file
        const existingTimeout = changeTimeouts.get(filePath);
        if (existingTimeout) {
          clearTimeout(existingTimeout);
        }

        // Check if we should force analysis due to frequent changes
        const shouldForceAnalysis =
          timeSinceLastChange > FORCED_ANALYSIS_INTERVAL;
        const delay = shouldForceAnalysis ? 0 : getChangeAnalysisDelay();

        if (shouldForceAnalysis) {
          outputChannel.appendLine(`[DEBUG] Forcing analysis for: ${filePath}`);
        } else {
          outputChannel.appendLine(
            `[DEBUG] Delaying analysis for: ${filePath} by ${delay}ms`,
          );
        }

        // Set new timeout for this specific file
        const newTimeout = setTimeout(async () => {
          await analyzeDocument(document);

          // Update last analysis time
          lastAnalysisTime.set(filePath, Date.now());
          // Clean up the timeout reference after it fires
          changeTimeouts.delete(filePath);
        }, delay);

        changeTimeouts.set(filePath, newTimeout);
      }
    },
  );
  context.subscriptions.push(onDidChangeTextDocument);

  // Clean up timeouts when documents are closed to prevent memory leaks
  const onDidCloseTextDocument = vscode.workspace.onDidCloseTextDocument(
    (document) => {
      const filePath = document.fileName;
      const timeout = changeTimeouts.get(filePath);
      if (timeout) {
        clearTimeout(timeout);
        changeTimeouts.delete(filePath);
      }
      lastAnalysisTime.delete(filePath);
    },
  );
  context.subscriptions.push(onDidCloseTextDocument);

  // Auto-analyze when switching between tabs/editors
  const onDidChangeVisibleTextEditors =
    vscode.window.onDidChangeVisibleTextEditors(async () => {
      const timestamp = new Date().toISOString();
      outputChannel.appendLine(
        `[DEBUG ${timestamp}] onDidChangeVisibleTextEditors fired`,
      );

      // Refresh minimap decorations for the active editor
      minimapService.refreshActiveEditor();

      const activeEditor = vscode.window.activeTextEditor;
      if (activeEditor && shouldAutoAnalyze(activeEditor.document)) {
        const fileName =
          activeEditor.document.fileName.split("/").pop() ||
          activeEditor.document.fileName;
        outputChannel.appendLine(
          `[DEBUG ${timestamp}] Triggering analysis for active editor: ${fileName}`,
        );
        await analyzeDocument(activeEditor.document);
      }
    });
  context.subscriptions.push(onDidChangeVisibleTextEditors);

  // Auto-analyze currently active file on activation
  if (vscode.window.activeTextEditor) {
    const document = vscode.window.activeTextEditor.document;
    const fileName = document.fileName.split("/").pop() || document.fileName;
    const timestamp = new Date().toISOString();
    outputChannel.appendLine(
      `[DEBUG ${timestamp}] Initial analysis check for active file: ${fileName}`,
    );
    if (shouldAutoAnalyze(document)) {
      outputChannel.appendLine(
        `[DEBUG ${timestamp}] Triggering initial analysis for: ${fileName}`,
      );
      analyzeDocument(document);
    }
  }
}

async function analyzeCurrentFile(): Promise<void> {
  const activeEditor = vscode.window.activeTextEditor;
  if (!activeEditor) {
    vscode.window.showWarningMessage("No active file to analyze");
    return;
  }

  if (activeEditor.document.uri.scheme !== "file") {
    vscode.window.showWarningMessage("Active document is not a file on disk");
    return;
  }

  await analyzeDocument(activeEditor.document);
}

async function analyzeDocument(document: vscode.TextDocument): Promise<void> {
  // Performance tracking
  const analysisTimer = performanceLogger.createTimer("Document analysis");
  analysisTimer.start();

  try {
    // Debug logging to track analysis calls
    const fileName = document.fileName.split("/").pop() || document.fileName;
    const timestamp = new Date().toISOString();
    const callId = Math.random().toString(36).substr(2, 9);
    outputChannel.appendLine(
      `[DEBUG ${timestamp}] analyzeDocument called for: ${fileName} (call-id: ${callId})`,
    );

    // Check if analysis is already in progress for this file
    if (analysisInProgress.get(document.fileName)) {
      outputChannel.appendLine(
        `[DEBUG ${timestamp}] Analysis already in progress for: ${fileName}, skipping duplicate call`,
      );
      return;
    }

    // Mark analysis as in progress
    analysisInProgress.set(document.fileName, true);

    try {
      // Get configuration with checksum for this file
      const configTimer = performanceLogger.createTimer(
        "Configuration loading",
      );
      configTimer.start();

      const config = await configManager.getConfig(document.fileName);
      if (!config) {
        outputChannel.appendLine(
          `[DEBUG ${timestamp}] No config found for: ${fileName}`,
        );
        return;
      }

      const configLoadTime = configTimer.stop();

      // Check if we have a valid cached result
      const cachedResult = enhancedTreeView.getCachedResult(
        document.fileName,
        document.getText(),
        config.checksum,
      );

      if (cachedResult) {
        outputChannel.appendLine(
          `[DEBUG ${timestamp}] Using cached analysis for: ${fileName} (config checksum: ${cachedResult.config.checksum.substring(
            0,
            8,
          )}...)`,
        );

        // Update tree view with cached result
        const uiTimer = performanceLogger.createTimer("UI update (cached)");
        uiTimer.start();
        enhancedTreeView.updateResults(cachedResult, document.getText());
        const uiUpdateTime = uiTimer.stop();

        const totalTime = analysisTimer.stop();

        // Log performance for cached result
        if (performanceLogger.isLoggingEnabled()) {
          performanceLogger.logMetrics(
            "Document Analysis (Cached)",
            {
              configLoadTime,
              uiUpdateTime,
              totalTime,
              cacheHit: true,
              fileSizeBytes: new TextEncoder().encode(document.getText())
                .length,
              lineCount: document.lineCount,
            },
            fileName,
          );
        }

        return;
      }

      outputChannel.appendLine(
        `[DEBUG ${timestamp}] Performing fresh analysis for: ${fileName} (config checksum: ${config.checksum.substring(
          0,
          8,
        )}...)`,
      );

      // Analyze the file using editor content
      const result = await patternMatcher.analyzeFile(
        document.fileName,
        config,
        document.getText(),
      );

      // Update tree view and minimap
      const uiTimer = performanceLogger.createTimer("UI update (fresh)");
      uiTimer.start();

      enhancedTreeView.updateResults(result, document.getText());
      minimapService.updateDecorations(result);

      const uiUpdateTime = uiTimer.stop();
      const totalTime = analysisTimer.stop();

      // Log comprehensive performance metrics
      if (performanceLogger.isLoggingEnabled()) {
        performanceLogger.logMetrics(
          "Document Analysis (Fresh)",
          {
            configLoadTime,
            fileAnalysisTime: result.analysisTime,
            uiUpdateTime,
            totalTime,
            cacheHit: false,
            fileSizeBytes: new TextEncoder().encode(document.getText()).length,
            lineCount: document.lineCount,
            matchCount: result.matches.length,
          },
          fileName,
        );
      }

      // Log file links if present (for debugging purposes)
      if (result.fileLinks && result.fileLinks.length > 0) {
        outputChannel.appendLine(
          `Found ${result.fileLinks.length} file links in ${fileName} - use F12 or Ctrl+Click to navigate`,
        );
      }
    } finally {
      // Always clear the in-progress flag
      analysisInProgress.delete(document.fileName);
    }
  } catch (error) {
    const errorTime = analysisTimer.elapsed();
    performanceLogger.logError("Document analysis", error as Error, errorTime);
    outputChannel.appendLine(`Error analyzing document: ${error}`);
    vscode.window.showErrorMessage(`Analysis failed: ${error}`);
    // Ensure we clear the in-progress flag even on error
    analysisInProgress.delete(document.fileName);
  }
}

export type OpenConfigurationResult =
  "opened" | "created" | "cancelled" | "noWorkspace" | "error";

export type CreateConfigurationResult =
  "created" | "existing" | "cancelled" | "noWorkspace" | "error";

interface ConfigurationQuickPickItem extends vscode.QuickPickItem {
  configuration?: ConfigurationFileEntry;
  action?: "create";
}

export async function openConfigurationFile(
  options: { globalConfigurationPath?: string } = {},
): Promise<OpenConfigurationResult> {
  try {
    const workspaceFolders = vscode.workspace.workspaceFolders;
    const configurationFiles = await listConfigurationFiles(
      workspaceFolders,
      options.globalConfigurationPath,
    );

    if (!workspaceFolders?.length && configurationFiles.length === 0) {
      vscode.window.showWarningMessage(
        "No workspace folder is open and no global configuration (~/.logconfig) was found.",
      );
      return "noWorkspace";
    }

    const items: ConfigurationQuickPickItem[] = configurationFiles.map(
      (configuration) => ({
        label: configuration.label,
        description: configuration.description,
        configuration,
      }),
    );

    if (workspaceFolders?.length) {
      items.push({
        label: "$(add) Create new configuration",
        description: "Create a .logconfig/example.yaml template",
        action: "create",
      });
    }

    const picked = await vscode.window.showQuickPick(items, {
      placeHolder:
        items.length === 1 && items[0].action === "create"
          ? "No configuration files found. Create one?"
          : "Select a log configuration to open",
      matchOnDescription: true,
    });

    if (!picked) {
      return "cancelled";
    }

    if (picked.action === "create") {
      const createResult = await createConfigurationFile();
      if (createResult === "existing") {
        return "opened";
      }
      return createResult;
    }

    if (!picked.configuration) {
      return "cancelled";
    }

    const document = await vscode.workspace.openTextDocument(
      picked.configuration.uri,
    );
    await vscode.window.showTextDocument(document);
    return "opened";
  } catch (error) {
    vscode.window.showErrorMessage(`Failed to open configuration: ${error}`);
    return "error";
  }
}

export async function createConfigurationFile(): Promise<CreateConfigurationResult> {
  try {
    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (!workspaceFolders?.length) {
      vscode.window.showWarningMessage("No workspace folder open");
      return "noWorkspace";
    }

    let targetFolder = workspaceFolders[0];
    if (workspaceFolders.length > 1) {
      const picked = await vscode.window.showQuickPick(
        workspaceFolders.map((folder) => ({
          label: folder.name,
          description: folder.uri.fsPath,
          folder,
        })),
        {
          placeHolder: "Select a workspace folder for the new configuration",
        },
      );

      if (!picked) {
        return "cancelled";
      }
      targetFolder = picked.folder;
    }

    const result = await createConfigurationTemplate(
      targetFolder.uri,
      getConfigurationTemplate(),
    );

    const document = await vscode.workspace.openTextDocument(result.uri);
    await vscode.window.showTextDocument(document);

    if (result.created) {
      vscode.window.showInformationMessage(
        `Created configuration template: ${path.basename(result.uri.fsPath)}`,
      );
      return "created";
    }

    vscode.window.showInformationMessage(
      `Configuration template already exists: ${path.basename(
        result.uri.fsPath,
      )}`,
    );
    return "existing";
  } catch (error) {
    vscode.window.showErrorMessage(`Failed to create configuration: ${error}`);
    return "error";
  }
}

function getConfigurationTemplate(): string {
  // Return basic template content - in a real implementation,
  // you'd load these from template files
  const baseTemplate = `version: "1.0"
name: "Log Configuration"
description: "Basic configuration for log file analysis"

matchers:
  - name: "Error Messages"
    type: "error"
    severity: "high"
    pattern: '(error|fail|exception|crash)'
    minimap: true
    includeInCount: true
    description: "Lines containing error-related keywords"
    ignoreCase: true
    icon: "$(error)"
    
  - name: "Warning Messages"
    type: "warning"
    severity: "medium"
    pattern: '(warn|warning|caution|alert)'
    minimap: true
    enabled: false
    description: "Lines containing warning-related keywords (disabled example)"
    ignoreCase: true
    icon: "$(warning)"

groups:
  - name: "Critical Issues"
    description: "Fatal errors and critical problems"
    matchers: ["fatal", "error"]
    icon: "$(error)"
    priority: 1
    
  - name: "Warnings"
    description: "Warning conditions"
    matchers: ["warning"]
    icon: "$(warning)"
    priority: 2
`;

  return baseTemplate;
}

async function toggleMinimapDecorations(): Promise<void> {
  const config = vscode.workspace.getConfiguration("flexible-log-analyzer");
  const currentValue = config.get<boolean>("showMinimapDecorations", true);
  const newValue = !currentValue;

  await config.update(
    "showMinimapDecorations",
    newValue,
    vscode.ConfigurationTarget.Workspace,
  );

  if (newValue) {
    // Re-analyze active file to show decorations
    if (
      vscode.window.activeTextEditor &&
      shouldAutoAnalyze(vscode.window.activeTextEditor.document)
    ) {
      await analyzeDocument(vscode.window.activeTextEditor.document);
    }
    vscode.window.showInformationMessage("Minimap decorations enabled");
  } else {
    // Clear all decorations
    minimapService.clearAllDecorations();
    vscode.window.showInformationMessage("Minimap decorations disabled");
  }
}

// this method is called when your extension is deactivated
export function deactivate() {
  // Clean up all pending timeouts
  for (const timeout of changeTimeouts.values()) {
    clearTimeout(timeout);
  }
  changeTimeouts.clear();
  lastAnalysisTime.clear();

  if (configManager) {
    configManager.dispose();
  }
  if (patternMatcher) {
    patternMatcher.dispose();
  }
  if (minimapService) {
    minimapService.dispose();
  }
  if (outputChannel) {
    outputChannel.dispose();
  }
}
