import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";

export const CONFIGURATION_DIRECTORY = ".logconfig";
export const CONFIGURATION_TEMPLATE_FILE = "example.yaml";

export interface ConfigurationFileEntry {
  uri: vscode.Uri;
  label: string;
  description: string;
  source: "workspace" | "global";
}

export interface ConfigurationTemplateResult {
  uri: vscode.Uri;
  created: boolean;
}

export function getGlobalConfigurationPath(
  homeDirectory: string = os.homedir(),
): string {
  return path.join(homeDirectory, ".logconfig");
}

function isConfigurationFile(name: string): boolean {
  return name.endsWith(".yaml") || name.endsWith(".yml");
}

/**
 * List `.logconfig/*.yaml` files for every workspace folder.
 */
export async function listWorkspaceConfigurationFiles(
  folders: readonly vscode.WorkspaceFolder[] | undefined,
): Promise<ConfigurationFileEntry[]> {
  if (!folders || folders.length === 0) {
    return [];
  }

  const entries: ConfigurationFileEntry[] = [];

  for (const folder of folders) {
    const directory = vscode.Uri.joinPath(folder.uri, CONFIGURATION_DIRECTORY);

    let children: [string, vscode.FileType][];
    try {
      children = await vscode.workspace.fs.readDirectory(directory);
    } catch {
      // A workspace folder does not have to contain a .logconfig directory.
      continue;
    }

    for (const [name, type] of children) {
      if (type !== vscode.FileType.File || !isConfigurationFile(name)) {
        continue;
      }

      entries.push({
        uri: vscode.Uri.joinPath(directory, name),
        label: name,
        description:
          folders.length > 1
            ? `Workspace: ${folder.name}`
            : `Workspace configuration`,
        source: "workspace",
      });
    }
  }

  return entries.sort((left, right) =>
    left.uri.fsPath.localeCompare(right.uri.fsPath),
  );
}

/**
 * List all configuration files the user can open: workspace configurations
 * from every workspace folder plus ~/.logconfig when it exists.
 */
export async function listConfigurationFiles(
  folders: readonly vscode.WorkspaceFolder[] | undefined = vscode.workspace
    .workspaceFolders,
  globalConfigurationPath: string = getGlobalConfigurationPath(),
): Promise<ConfigurationFileEntry[]> {
  const entries = await listWorkspaceConfigurationFiles(folders);

  try {
    await vscode.workspace.fs.stat(vscode.Uri.file(globalConfigurationPath));
    entries.push({
      uri: vscode.Uri.file(globalConfigurationPath),
      label: "~/.logconfig",
      description: "Global configuration",
      source: "global",
    });
  } catch {
    // The global configuration is optional.
  }

  return entries;
}

/**
 * Create `.logconfig/example.yaml` in a workspace folder. An existing
 * template is never overwritten.
 */
export async function createConfigurationTemplate(
  workspaceFolderUri: vscode.Uri,
  templateContent: string,
): Promise<ConfigurationTemplateResult> {
  const directory = vscode.Uri.joinPath(
    workspaceFolderUri,
    CONFIGURATION_DIRECTORY,
  );
  await vscode.workspace.fs.createDirectory(directory);

  const target = vscode.Uri.joinPath(directory, CONFIGURATION_TEMPLATE_FILE);

  try {
    await vscode.workspace.fs.stat(target);
    return { uri: target, created: false };
  } catch {
    // File does not exist yet; write the template below.
  }

  await vscode.workspace.fs.writeFile(
    target,
    Buffer.from(templateContent, "utf8"),
  );

  return { uri: target, created: true };
}
