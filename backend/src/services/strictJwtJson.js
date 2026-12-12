const { TextDecoder } = require('node:util');

const MAX_DEPTH = 32;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

// JSON.parse validates the grammar. This walk only records object keys before
// duplicate information is lost. Its input is already bounded by the bearer limit.
function hasUniqueProperties(json) {
  let cursor = 0;

  function skipWhitespace() {
    while (' \t\r\n'.includes(json[cursor] ?? '\0')) cursor++;
  }

  function skipString() {
    cursor++;
    while (json[cursor] !== '"') {
      if (json[cursor] === '\\') cursor++;
      cursor++;
    }
    cursor++;
  }

  function visit(depth) {
    skipWhitespace();
    const opening = json[cursor];
    if (opening === '"') {
      skipString();
      return true;
    }
    if (opening !== '{' && opening !== '[') {
      // The grammar check has already validated numbers and literals.
      while (!' \t\r\n,]}'.includes(json[cursor] ?? ' ')) cursor++;
      return true;
    }
    if (depth > MAX_DEPTH) return false;

    const closing = opening === '{' ? '}' : ']';
    const keys = opening === '{' ? new Set() : null;
    cursor++;
    skipWhitespace();
    while (json[cursor] !== closing) {
      if (keys) {
        const start = cursor;
        skipString();
        const key = JSON.parse(json.slice(start, cursor));
        if (keys.has(key)) return false;
        keys.add(key);
        skipWhitespace();
        cursor++; // colon
      }
      if (!visit(depth + 1)) return false;
      skipWhitespace();
      if (json[cursor] === ',') {
        cursor++;
        skipWhitespace();
      }
    }
    cursor++;
    return true;
  }

  return visit(1);
}

function isStrictJwtObject(bytes) {
  let json;
  try {
    json = utf8.decode(bytes);
  } catch (error) {
    if (error.code === 'ERR_ENCODING_INVALID_ENCODED_DATA') return false;
    throw error;
  }
  let object;
  try {
    object = JSON.parse(json);
  } catch (error) {
    if (error instanceof SyntaxError) return false;
    throw error;
  }
  return object !== null && typeof object === 'object' && !Array.isArray(object) && hasUniqueProperties(json);
}

module.exports = { isStrictJwtObject };
