// Export the report content defined in build_report.js to Markdown, without building the Word file.
// Usage: node export_md.js <report_dir> <out.md>
// The 'docx' module is replaced by recording stubs, so build_report.js runs unchanged.
const fs = require('fs');
const path = require('path');
const Module = require('module');

const DIR = path.resolve(process.argv[2] || __dirname);
const OUT = process.argv[3] || path.join(DIR, 'report.md');

// map image bytes back to file names in figs/
const figDir = path.join(DIR, 'figs');
const figByData = new Map();
for (const f of fs.readdirSync(figDir)) {
  if (f.endsWith('.png')) figByData.set(fs.readFileSync(path.join(figDir, f)).toString('base64'), f);
}

class Rec { constructor(o) { this.o = o || {}; } }
class Paragraph extends Rec {}
class TextRun extends Rec {}
class ImageRun extends Rec {}
class Table extends Rec {}
class TableRow extends Rec {}
class TableCell extends Rec {}
class Document extends Rec {}
let captured = null;
const stub = {
  Document, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell,
  AlignmentType: { CENTER: 'center', LEFT: 'left', JUSTIFIED: 'both', RIGHT: 'right' },
  SectionType: { CONTINUOUS: 'continuous' }, WidthType: { DXA: 'dxa' },
  BorderStyle: { SINGLE: 'single', NONE: 'none' }, VerticalAlign: { CENTER: 'center' },
  ShadingType: { CLEAR: 'clear' },
  Packer: { toBuffer: (doc) => { captured = doc; return new Promise(() => {}); } },
};
const origLoad = Module._load;
Module._load = function (req, ...rest) { return req === 'docx' ? stub : origLoad.call(this, req, ...rest); };

process.argv[2] = DIR;
require(path.join(DIR, 'build_report.js'));

const esc = (t) => t.replace(/([\\`*_~|<>])/g, '\\$1');
function runMd(r) {
  if (r instanceof ImageRun) {
    const name = figByData.get(Buffer.from(r.o.data).toString('base64')) || 'image.png';
    return `![${name}](figs/${name})`;
  }
  let t = esc(r.o.text || '');
  if (!t.trim()) return t;
  if (r.o.subScript) t = `<sub>${t}</sub>`;
  if (r.o.superScript) t = `<sup>${t}</sup>`;
  const lead = t.match(/^\s*/)[0], trail = t.match(/\s*$/)[0], core = t.trim();
  let c = core;
  if (r.o.italics) c = `*${c}*`;
  if (r.o.bold || r.o.highlight) c = `**${c}**`;
  return lead + c + trail;
}
const inline = (p) => (p.o.children || []).map(runMd).join('').replace(/\*\*\*\*/g, '');

function paraMd(p) {
  const kids = p.o.children || [];
  const first = kids[0] && kids[0].o;
  const text = inline(p);
  if (!text.trim()) return '';
  if (kids.length === 1 && kids[0] instanceof TextRun && first.bold) {
    const plain = first.text;
    if (first.size === 30) return `# ${plain}`;
    if (first.size === 24) return `## ${plain}`;
    if (first.size === 21) return `### ${plain}`;
    if (first.size === 20) return `#### ${plain}`;
  }
  if (p.o.border) return `> ${text}`;
  if (p.o.bullet) return `- ${text}`;
  return text.replace(/\t/g, ' ');
}
function tableMd(t) {
  const rows = t.o.rows.map((r) => r.o.children.map((c) => c.o.children.map(inline).join(' ').replace(/\*\*/g, '').trim()));
  const n = Math.max(...rows.map((r) => r.length));
  const line = (r) => `| ${Array.from({ length: n }, (_, i) => r[i] ?? '').join(' | ')} |`;
  return [line(rows[0]), `|${' --- |'.repeat(n)}`, ...rows.slice(1).map(line)].join('\n');
}

const blocks = [];
for (const s of captured.o.sections) {
  for (const el of s.children) {
    const md = el instanceof Table ? tableMd(el) : paraMd(el);
    if (md) blocks.push(md);
  }
}
fs.writeFileSync(OUT, blocks.join('\n\n') + '\n', 'utf8');
console.log('wrote', OUT, blocks.length, 'blocks');
process.exit(0);
