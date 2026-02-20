// IPC argument validation helpers

export function assertString(val: unknown, name: string, maxLen = 1024): string {
  if (typeof val !== 'string') {
    throw new Error(`${name} must be a string, got ${typeof val}`);
  }
  if (val.length > maxLen) {
    throw new Error(`${name} exceeds max length of ${maxLen}`);
  }
  return val;
}

export function assertCLIType(val: unknown): string {
  const str = assertString(val, 'cliType', 64);
  if (!/^[a-z][a-z0-9_-]*$/.test(str)) {
    throw new Error(`Invalid CLI type: "${str}"`);
  }
  return str;
}

export function assertPositiveInt(val: unknown, name: string, max = 10000): number {
  if (typeof val !== 'number' || !Number.isInteger(val) || val < 1 || val > max) {
    throw new Error(`${name} must be a positive integer (1-${max}), got ${val}`);
  }
  return val;
}

export function assertBoolean(val: unknown, name: string): boolean {
  if (typeof val !== 'boolean') {
    throw new Error(`${name} must be a boolean, got ${typeof val}`);
  }
  return val;
}

export function assertStringArray(val: unknown, name: string, maxItems = 100): string[] {
  if (!Array.isArray(val)) {
    throw new Error(`${name} must be an array, got ${typeof val}`);
  }
  if (val.length > maxItems) {
    throw new Error(`${name} exceeds max items of ${maxItems}`);
  }
  for (let i = 0; i < val.length; i++) {
    if (typeof val[i] !== 'string') {
      throw new Error(`${name}[${i}] must be a string, got ${typeof val[i]}`);
    }
  }
  return val as string[];
}

export function assertOptionalString(val: unknown, name: string, maxLen = 1024): string | undefined {
  if (val === undefined || val === null) return undefined;
  return assertString(val, name, maxLen);
}
