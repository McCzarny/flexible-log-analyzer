import * as path from "path";
import * as vscode from "vscode";

/**
 * Settings that control the automatic analysis triggers.
 */
export interface AutoAnalysisSettings {
  /** Analyse files when they are opened or saved. */
  enabled: boolean;
  /** Analyse files while their content changes. */
  analyzeOnChange: boolean;
  /** Debounce delay for change analysis. */
  changeDelayMs: number;
}

/**
 * Minimal configuration reader, kept separate from the VS Code type so the
 * policy can be tested without changing the user's settings.
 */
export interface ConfigurationReader {
  get<T>(section: string, defaultValue: T): T;
}

export const SETTINGS_SECTION = "flexible-log-analyzer";

const LOG_EXTENSIONS = [".log", ".out", ".txt"];

export function readAutoAnalysisSettings(
  configuration: ConfigurationReader = vscode.workspace.getConfiguration(
    SETTINGS_SECTION,
  ),
): AutoAnalysisSettings {
  return {
    enabled: configuration.get<boolean>("enableAutoAnalysis", true),
    analyzeOnChange: configuration.get<boolean>(
      "enableAutoAnalysisOnChange",
      true,
    ),
    changeDelayMs: configuration.get<number>("changeAnalysisDelay", 1000),
  };
}

/**
 * Documents eligible for automatic analysis are real files with a log-like
 * extension (or no extension at all). Untitled buffers and virtual documents
 * are never analysed automatically.
 */
export function isAnalyzableDocument(
  document: Pick<vscode.TextDocument, "fileName" | "isUntitled" | "uri">,
): boolean {
  if (document.isUntitled || document.uri.scheme !== "file") {
    return false;
  }

  const fileName = document.fileName.toLowerCase();
  const extension = path.extname(fileName).toLowerCase();
  const hasLogExtension = LOG_EXTENSIONS.includes(extension);
  const hasNoExtension = extension.length === 0;

  return hasLogExtension || hasNoExtension;
}

export function shouldAutoAnalyze(
  document: Pick<vscode.TextDocument, "fileName" | "isUntitled" | "uri">,
  settings: AutoAnalysisSettings = readAutoAnalysisSettings(),
): boolean {
  return settings.enabled && isAnalyzableDocument(document);
}

export function shouldAnalyzeOnChange(
  settings: AutoAnalysisSettings = readAutoAnalysisSettings(),
): boolean {
  return settings.enabled && settings.analyzeOnChange;
}

export function getChangeAnalysisDelay(
  settings: AutoAnalysisSettings = readAutoAnalysisSettings(),
): number {
  return settings.changeDelayMs;
}
