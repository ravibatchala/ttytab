// Small recursive-descent arithmetic parser. No eval, no Function.

export function parseCalc(input) {
  const src = String(input ?? '').trim();
  if (!src || src.length > 200) return null;
  const tokens = tokenize(src);
  if (!tokens) return null;
  const parser = createParser(tokens);
  const value = parser.expression();
  if (value === null || !parser.atEnd()) return null;
  return Number.isFinite(value) ? value : null;
}

// Only treat a query as a calculation when it actually contains an operator.
export function calcResult(input) {
  const src = String(input ?? '').trim();
  if (!/[+\-*/%^()]/.test(src)) return null;
  const value = parseCalc(src);
  if (value === null) return null;
  return formatNumber(value);
}

export function formatNumber(value) {
  if (!Number.isFinite(value)) return null;
  if (value === 0) return '0';
  const rounded = Number(value.toPrecision(12));
  if (Math.abs(rounded) >= 1e15 || Math.abs(rounded) < 1e-6) {
    return rounded.toExponential().replace('e+', 'e');
  }
  return String(rounded);
}

function tokenize(src) {
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      i++;
      continue;
    }
    if ((c >= '0' && c <= '9') || c === '.') {
      const m = /^(?:\d+(?:\.\d*)?|\.\d+)/.exec(src.slice(i));
      if (!m) return null;
      const n = Number(m[0]);
      if (!Number.isFinite(n)) return null;
      tokens.push({ t: 'num', v: n });
      i += m[0].length;
      continue;
    }
    if ('+-*/%^()'.includes(c)) {
      tokens.push({ t: c });
      i++;
      continue;
    }
    return null;
  }
  return tokens.length ? tokens : null;
}

function createParser(tokens) {
  let pos = 0;
  const peek = () => tokens[pos];

  function eat(type) {
    if (tokens[pos] && tokens[pos].t === type) {
      pos++;
      return true;
    }
    return false;
  }

  function expression() {
    let value = term();
    if (value === null) return null;
    while (peek() && (peek().t === '+' || peek().t === '-')) {
      const op = tokens[pos++].t;
      const rhs = term();
      if (rhs === null) return null;
      value = op === '+' ? value + rhs : value - rhs;
      if (!Number.isFinite(value)) return null;
    }
    return value;
  }

  function term() {
    let value = unary();
    if (value === null) return null;
    while (peek() && (peek().t === '*' || peek().t === '/' || peek().t === '%')) {
      const op = tokens[pos++].t;
      const rhs = unary();
      if (rhs === null) return null;
      if ((op === '/' || op === '%') && rhs === 0) return null;
      if (op === '*') value = value * rhs;
      else if (op === '/') value = value / rhs;
      else value = value % rhs;
      if (!Number.isFinite(value)) return null;
    }
    return value;
  }

  function unary() {
    if (eat('-')) {
      const v = unary();
      return v === null ? null : -v;
    }
    if (eat('+')) return unary();
    return power();
  }

  function power() {
    const base = primary();
    if (base === null) return null;
    if (eat('^')) {
      const exp = unary();
      if (exp === null) return null;
      const v = Math.pow(base, exp);
      return Number.isFinite(v) ? v : null;
    }
    return base;
  }

  function primary() {
    const tok = peek();
    if (!tok) return null;
    if (tok.t === 'num') {
      pos++;
      return tok.v;
    }
    if (tok.t === '(') {
      pos++;
      const v = expression();
      if (v === null) return null;
      if (!eat(')')) return null;
      return v;
    }
    return null;
  }

  return { expression, atEnd: () => pos === tokens.length };
}
