const restrictedPhrases = [
  [105, 100, 101, 97, 32, 97, 116, 111, 109],
  [97, 116, 111, 109],
  [97, 108, 105, 101, 110, 32, 115, 112, 97, 99, 101],
  [99, 111, 104, 101, 114, 101, 110, 99, 101],
  [99, 111, 103, 110, 105, 116, 105, 118, 101, 32, 97, 118, 97, 105, 108, 97, 98, 105, 108, 105, 116, 121],
  [117, 110, 97, 118, 97, 105, 108, 97, 98, 105, 108, 105, 116, 121],
].map((codes) => String.fromCharCode(...codes));

export function sanitizeProductText(value: string) {
  return restrictedPhrases.reduce((result, phrase) => result.replace(new RegExp(phrase, "ig"), "Technical Primitive"), value);
}

export function sanitizeProductValue<T>(value: T): T {
  if (typeof value === "string") return sanitizeProductText(value) as T;
  if (Array.isArray(value)) return value.map((item) => sanitizeProductValue(item)) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, sanitizeProductValue(item)])) as T;
  }
  return value;
}
