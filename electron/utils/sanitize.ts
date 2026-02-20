// Input sanitization utilities for command injection prevention

const SAFE_MODEL_NAME = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/;
const SAFE_PACKAGE_NAME = /^[a-zA-Z0-9@][a-zA-Z0-9._@/-]*$/;
const SAFE_CLI_ID = /^[a-z][a-z0-9_-]*$/;
const DANGEROUS_SHELL_CHARS = /[;|&`$(){}><]/;
const SHELL_CONTROL_CHARS = /[\r\n\t]/;
const SAFE_ICON_DATA_URL = /^data:image\/(?:png|jpe?g|webp|svg\+xml|x-icon);base64,[a-zA-Z0-9+/=]+$/;
const MAX_ICON_DATA_URL_LENGTH = 3 * 1024 * 1024; // ~2.2MB binary payload

export function validateModelName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 128) {
    throw new Error(`Invalid model name: must be 1-128 characters`);
  }
  if (!SAFE_MODEL_NAME.test(trimmed)) {
    throw new Error(`Invalid model name: "${trimmed}" contains disallowed characters`);
  }
  return trimmed;
}

export function validatePackageName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 214) {
    throw new Error(`Invalid package name: must be 1-214 characters`);
  }
  if (!SAFE_PACKAGE_NAME.test(trimmed)) {
    throw new Error(`Invalid package name: "${trimmed}" contains disallowed characters`);
  }
  return trimmed;
}

export function validateCLIId(id: string): string {
  const trimmed = id.trim();
  if (!trimmed || trimmed.length > 64) {
    throw new Error(`Invalid CLI ID: must be 1-64 characters`);
  }
  if (!SAFE_CLI_ID.test(trimmed)) {
    throw new Error(`Invalid CLI ID: "${trimmed}" must start with a letter and contain only lowercase alphanumeric, hyphens, underscores`);
  }
  return trimmed;
}

export function validateShellCommand(command: string): string {
  const trimmed = command.trim();
  if (!trimmed || trimmed.length > 1024) {
    throw new Error(`Invalid shell command: must be 1-1024 characters`);
  }
  if (SHELL_CONTROL_CHARS.test(trimmed)) {
    throw new Error('Invalid shell command: contains control characters');
  }
  if (DANGEROUS_SHELL_CHARS.test(trimmed)) {
    throw new Error(`Invalid shell command: contains dangerous characters (;|&\`$(){}><)`);
  }
  return trimmed;
}

export function validateIconDataUrl(iconUrl: string): string {
  const trimmed = iconUrl.trim();
  if (!trimmed) {
    throw new Error('Invalid icon URL: cannot be empty');
  }
  if (trimmed.length > MAX_ICON_DATA_URL_LENGTH) {
    throw new Error('Invalid icon URL: exceeds maximum allowed size');
  }
  if (!SAFE_ICON_DATA_URL.test(trimmed)) {
    throw new Error('Invalid icon URL: only base64-encoded image data URLs are allowed');
  }
  return trimmed;
}
