// 金额与格式化工具：全工程金额一律整数「分」。
// 单位约定见 docs/design.md：输入允许 元/万 的 number 或数字字符串，输出分；
// 字符串定点解析规避 0.1 类浮点误差。非法输入一律 throw，页面层 catch 后 toast。

// 元 → 分（四舍五入到分）
function yuanToFen(v) {
  const s = normalize(v);
  // 整数部分×100 + 两位小数 + 第三位四舍五入
  const dot = s.indexOf('.');
  const int = dot === -1 ? s : s.slice(0, dot);
  const frac = dot === -1 ? '' : s.slice(dot + 1);
  const two = (frac + '00').slice(0, 2);
  const third = frac.length > 2 ? Number(frac[2]) : 0;
  let fen = parseInt(int, 10) * 100 + parseInt(two || '0', 10);
  if (third >= 5) fen += 1;
  return fen;
}

// 万 → 分（万×10^6，字符串移位，避免 0.1234 万类小数经浮点丢失精度）
function wanToFen(v) {
  const s = normalize(v);
  const dot = s.indexOf('.');
  const int = dot === -1 ? s : s.slice(0, dot);
  const frac = dot === -1 ? '' : s.slice(dot + 1);
  const digits = (int + frac + '000000').slice(0, int.length + 6);
  return parseInt(digits, 10);
}

function normalize(v) {
  const s = typeof v === 'number' ? String(v) : (typeof v === 'string' ? v.trim() : null);
  if (!s || !/^\d+(\.\d+)?$/.test(s)) throw Error('参数不合法：金额必须是正数（收到 ' + v + '）');
  return s;
}

function group(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

// 分 → 元字符串：123456789 → '1,234,567.89'
function fenToYuan(fen) {
  if (!Number.isInteger(fen) || fen < 0) throw Error('参数不合法：分值必须是非负整数');
  const yuan = Math.floor(fen / 100);
  const rest = String(fen % 100).padStart(2, '0');
  return group(yuan) + '.' + rest;
}

// 分 → 万字符串：0 显示 '0万'
function fenToWan(fen, digits) {
  if (!Number.isInteger(fen) || fen < 0) throw Error('参数不合法：分值必须是非负整数');
  const d = digits === undefined ? 2 : digits;
  if (fen === 0) return '0万';
  return (fen / 1e6).toFixed(d) + '万';
}

// 百分点数 → 百分比字符串，去尾零：3.5 → '3.5%'，2.525(三位) → '2.525%'
function percent(pct, digits) {
  const d = digits === undefined ? 2 : digits;
  if (!Number.isFinite(Number(pct))) throw Error('参数不合法：利率');
  return stripZeros(Number(pct).toFixed(d)) + '%';
}

function ratio(pct, digits) {
  return percent(pct, digits === undefined ? 1 : digits);
}

function stripZeros(s) {
  return s.indexOf('.') === -1 ? s : s.replace(/0+$/, '').replace(/\.$/, '');
}

// 计算输入守卫：必须是正整数分
function validateFen(fen) {
  if (!Number.isInteger(fen) || fen <= 0) throw Error('参数不合法：金额必须为正整数分（收到 ' + fen + '）');
}

module.exports = { yuanToFen, wanToFen, fenToYuan, fenToWan, percent, ratio, validateFen };
