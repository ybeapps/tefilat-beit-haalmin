/* Composition engine + UI for tefilat-beit-haalmin.
   Pure logic (compose) is testable in node; DOM wiring is guarded. */

var FINAL_LETTERS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
var SEVEN_ORDER = [33, 16, 17, 72, 91, 104, 130];
var CHAPTER_NUMERAL = { 33: 'ל״ג', 16: 'ט״ז', 17: 'י״ז', 72: 'ע״ב', 91: 'צ״א', 104: 'ק״ד', 130: 'ק״ל' };
var NESHAMA_LETTERS = ['נ', 'ש', 'מ', 'ה'];

/* Distinct Hebrew letters of a name, in order, final forms normalized. */
function nameLetters(name) {
  var seen = {};
  var out = [];
  (name || '').split('').forEach(function (ch) {
    ch = FINAL_LETTERS[ch] || ch;
    if (ch >= 'א' && ch <= 'ת' && !seen[ch]) {
      seen[ch] = true;
      out.push(ch);
    }
  });
  return out;
}

function fallbackName(gender) { return gender === 'f' ? 'פלונית' : 'פלוני'; }

function fillPlaceholders(text, ctx) {
  var name = (ctx.name || '').trim() || fallbackName(ctx.gender);
  var father = (ctx.father || '').trim() || 'פלוני';
  var mother = (ctx.mother || '').trim() || 'פלונית';
  return text
    .replace(/\{\{name\}\}/g, name)
    .replace(/\{\{father\}\}/g, father)
    .replace(/\{\{mother\}\}/g, mother);
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/* Build the assembled prayer.
   state: { name, father, mother, gender: 'm'|'f', enabled: { sectionId: bool } }
   data:  { SECTIONS, PSALMS }
   Returns: { title, blocks: [{ id, title, note, segments: [{ heading?, role?, text }] }] } */
function compose(state, data) {
  var ctx = {
    name: state.name || '',
    father: state.father || '',
    mother: state.mother || '',
    gender: state.gender === 'f' ? 'f' : 'm'
  };
  var displayName = ctx.name.trim();
  var title = displayName
    ? 'תפילה לעילוי נשמת ' + displayName + ' ' + (ctx.gender === 'f' ? 'בת' : 'בן') + ' ' + (ctx.father.trim() || 'פלוני')
    : 'תפילה בבית העלמין';

  var blocks = [];
  data.SECTIONS.forEach(function (section) {
    if (state.enabled && state.enabled[section.id] === false) return;
    if (state.enabled && state.enabled[section.id] !== true && section.defaultOn === false) return;
    var block = { id: section.id, title: section.title, note: section.note || '', segments: [] };
    var body = section.body;

    if (body.generated === 'seven') {
      SEVEN_ORDER.forEach(function (ch) {
        block.segments.push({ heading: 'פרק ' + CHAPTER_NUMERAL[ch], text: data.PSALMS.seven[String(ch)] });
      });
    } else if (body.generated === 'name-letters') {
      var letters = nameLetters(ctx.name);
      if (!letters.length) {
        block.segments.push({ text: 'יש למלא את שם הנפטר/ת כדי לכלול את קטעי קי״ט לפי אותיות השם.' });
      } else {
        letters.forEach(function (letter) {
          block.segments.push({ heading: 'אות ' + letter, text: data.PSALMS.psalm119[letter] });
        });
      }
    } else if (body.generated === 'neshama-letters') {
      NESHAMA_LETTERS.forEach(function (letter) {
        block.segments.push({ heading: 'אות ' + letter, text: data.PSALMS.psalm119[letter] });
      });
    } else if (body.segments) {
      body.segments.forEach(function (seg) {
        block.segments.push({ role: seg.role, text: seg.text });
      });
    } else {
      var text = typeof body === 'string' ? body : body[ctx.gender];
      block.segments.push({ text: fillPlaceholders(text, ctx) });
    }
    blocks.push(block);
  });

  return { title: title, blocks: blocks };
}

/* ---------- .docx export (real Word file, no dependencies) ----------
   A .docx is a ZIP of XML parts. We build it with stored (uncompressed)
   entries, so no compression library is needed — the file works offline,
   e.g. at the cemetery. */

function xmlEscape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

var CRC_TABLE = (function () {
  var table = [];
  for (var n = 0; n < 256; n++) {
    var c = n;
    for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  var crc = 0xFFFFFFFF;
  for (var i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function le16(n) { return [n & 0xFF, (n >> 8) & 0xFF]; }
function le32(n) { return [n & 0xFF, (n >> 8) & 0xFF, (n >> 16) & 0xFF, (n >> 24) & 0xFF]; }

/* files: [{ name, data: Uint8Array }] -> Uint8Array (ZIP, stored entries) */
function zipStored(files) {
  var out = [];
  var central = [];
  files.forEach(function (f) {
    var nameBytes = new TextEncoder().encode(f.name);
    var crc = crc32(f.data);
    var offset = out.length;
    // DOS date/time: 2026-12-07 08:00
    var dosTime = (8 << 11), dosDate = ((2026 - 1980) << 9) | (12 << 5) | 7;
    out.push.apply(out, le32(0x04034b50).concat(le16(20), le16(0x0800), le16(0),
      le16(dosTime), le16(dosDate), le32(crc), le32(f.data.length), le32(f.data.length),
      le16(nameBytes.length), le16(0)));
    out.push.apply(out, Array.prototype.slice.call(nameBytes));
    out.push.apply(out, Array.prototype.slice.call(f.data));
    central.push({ nameBytes: nameBytes, crc: crc, size: f.data.length, offset: offset, dosTime: dosTime, dosDate: dosDate });
  });
  var cdOffset = out.length;
  central.forEach(function (c) {
    out.push.apply(out, le32(0x02014b50).concat(le16(20), le16(20), le16(0x0800), le16(0),
      le16(c.dosTime), le16(c.dosDate), le32(c.crc), le32(c.size), le32(c.size),
      le16(c.nameBytes.length), le16(0), le16(0), le16(0), le16(0), le32(0), le32(c.offset)));
    out.push.apply(out, Array.prototype.slice.call(c.nameBytes));
  });
  var cdSize = out.length - cdOffset;
  out.push.apply(out, le32(0x06054b50).concat(le16(0), le16(0), le16(central.length), le16(central.length), le32(cdSize), le32(cdOffset), le16(0)));
  return new Uint8Array(out);
}

var DOCX_CONTENT_TYPES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
  '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
  '</Types>';

var DOCX_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
  '</Relationships>';

var DOCX_DOC_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
  '</Relationships>';

var DOCX_STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  '<w:docDefaults><w:rPrDefault><w:rPr>' +
  '<w:rFonts w:ascii="David" w:hAnsi="David" w:cs="David"/><w:sz w:val="26"/><w:szCs w:val="26"/><w:rtl w:val="1"/>' +
  '</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:bidi w:val="1"/><w:jc w:val="right"/></w:pPr></w:pPrDefault></w:docDefaults>' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/>' +
  '<w:pPr><w:bidi w:val="1"/><w:jc w:val="both"/><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr>' +
  '<w:rPr><w:rFonts w:ascii="David" w:hAnsi="David" w:cs="David"/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>' +
  '<w:pPr><w:jc w:val="center"/><w:spacing w:before="240" w:after="120"/></w:pPr>' +
  '<w:rPr><w:b w:val="1"/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>' +
  '<w:pPr><w:jc w:val="right"/><w:spacing w:before="240" w:after="60"/></w:pPr>' +
  '<w:rPr><w:b w:val="1"/><w:sz w:val="30"/><w:szCs w:val="30"/></w:rPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>' +
  '<w:pPr><w:jc w:val="right"/><w:spacing w:before="200" w:after="40"/></w:pPr>' +
  '<w:rPr><w:b w:val="1"/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style>' +
  '</w:styles>';

function docxRun(text, opts) {
  opts = opts || {};
  var rPr = '<w:rPr><w:rFonts w:ascii="David" w:hAnsi="David" w:cs="David"/>' +
    '<w:sz w:val="' + (opts.size || 26) + '"/><w:szCs w:val="' + (opts.size || 26) + '"/>' +
    (opts.bold ? '<w:b w:val="1"/>' : '') + '<w:rtl w:val="1"/></w:rPr>';
  return '<w:r>' + rPr + '<w:t xml:space="preserve">' + xmlEscape(text) + '</w:t></w:r>';
}

function docxPara(runs, style) {
  var pPr = style ? '<w:pPr><w:pStyle w:val="' + style + '"/></w:pPr>' : '';
  return '<w:p>' + pPr + runs + '</w:p>';
}

function docxDocumentXml(result) {
  var body = docxPara(docxRun(result.title, { size: 36, bold: true }), 'Heading1');
  result.blocks.forEach(function (block) {
    body += docxPara(docxRun(block.title, { size: 30, bold: true }), 'Heading2');
    block.segments.forEach(function (seg) {
      if (seg.heading) body += docxPara(docxRun(seg.heading, { size: 28, bold: true }), 'Heading3');
      else if (seg.role) body += docxPara(docxRun(seg.role + ': ', { bold: true }) + docxRun(seg.text), null);
      else body += docxPara(docxRun(seg.text), null);
    });
  });
  // A4, ~2cm margins
  body += '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>';
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:body>' + body + '</w:body></w:document>';
}

/* Build the .docx file bytes for the composed prayer. */
function buildDocx(state, data) {
  var result = compose(state, data);
  var enc = function (s) { return new TextEncoder().encode(s); };
  return zipStored([
    { name: '[Content_Types].xml', data: enc(DOCX_CONTENT_TYPES) },
    { name: '_rels/.rels', data: enc(DOCX_RELS) },
    { name: 'word/_rels/document.xml.rels', data: enc(DOCX_DOC_RELS) },
    { name: 'word/styles.xml', data: enc(DOCX_STYLES) },
    { name: 'word/document.xml', data: enc(docxDocumentXml(result)) }
  ]);
}

function wordFileName(state) {
  var name = (state.name || '').trim().replace(/[\\/:*?"<>|]/g, '');
  return name ? 'תפילת-בית-העלמין-' + name + '.docx' : 'תפילת-בית-העלמין.docx';
}

function exportWord(state) {
  var bytes = buildDocx(state, { SECTIONS: SECTIONS, PSALMS: PSALMS });
  var blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = wordFileName(state);
  document.body.appendChild(a);
  a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/* ---------- DOM ---------- */

function sectionHtml(block) {
  var html = '<section class="prayer-section"><h3>' + escapeHtml(block.title) + '</h3>';
  block.segments.forEach(function (seg) {
    if (seg.heading) html += '<h4>' + escapeHtml(seg.heading) + '</h4>';
    if (seg.role) html += '<p><strong>' + escapeHtml(seg.role) + ':</strong> ' + escapeHtml(seg.text) + '</p>';
    else html += '<p>' + escapeHtml(seg.text) + '</p>';
  });
  return html + '</section>';
}

function defaultState() {
  var enabled = {};
  SECTIONS.forEach(function (s) { enabled[s.id] = !!s.defaultOn; });
  return { name: '', father: '', mother: '', gender: 'm', enabled: enabled };
}

function loadState() {
  try {
    var saved = JSON.parse(localStorage.getItem('tefilat-beit-haalmin') || 'null');
    if (saved && saved.enabled) return saved;
  } catch (e) { /* ignore */ }
  return defaultState();
}

function saveState(state) {
  try { localStorage.setItem('tefilat-beit-haalmin', JSON.stringify(state)); } catch (e) { /* ignore */ }
}

function render(state) {
  var result = compose(state, { SECTIONS: SECTIONS, PSALMS: PSALMS });
  var titleEl = document.getElementById('preview-title');
  titleEl.textContent = result.title;
  var preview = document.getElementById('preview-body');
  preview.innerHTML = result.blocks.map(sectionHtml).join('');
}

function init() {
  var state = loadState();

  document.getElementById('input-name').value = state.name;
  document.getElementById('input-father').value = state.father;
  document.getElementById('input-mother').value = state.mother;
  document.querySelector('input[name="gender"][value="' + state.gender + '"]').checked = true;

  var list = document.getElementById('section-list');
  SECTIONS.forEach(function (section) {
    var label = document.createElement('label');
    label.className = 'section-toggle';
    var box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = !!state.enabled[section.id];
    box.addEventListener('change', function () {
      state.enabled[section.id] = box.checked;
      saveState(state);
      render(state);
    });
    label.appendChild(box);
    var span = document.createElement('span');
    span.innerHTML = '<strong>' + escapeHtml(section.title) + '</strong>' +
      (section.note ? ' <span class="note">' + escapeHtml(section.note) + '</span>' : '') +
      (section.minhag !== 'all' ? ' <span class="minhag">' + (section.minhag === 'ashkenazi' ? 'אשכנז' : 'ספרד') + '</span>' : '');
    label.appendChild(span);
    list.appendChild(label);
  });

  ['input-name', 'input-father', 'input-mother'].forEach(function (id, i) {
    var key = ['name', 'father', 'mother'][i];
    document.getElementById(id).addEventListener('input', function (e) {
      state[key] = e.target.value;
      saveState(state);
      render(state);
    });
  });
  document.querySelectorAll('input[name="gender"]').forEach(function (radio) {
    radio.addEventListener('change', function () {
      state.gender = radio.value;
      saveState(state);
      render(state);
    });
  });
  document.getElementById('print-btn').addEventListener('click', function () { window.print(); });
  document.getElementById('word-btn').addEventListener('click', function () { exportWord(state); });
  document.getElementById('reset-btn').addEventListener('click', function () {
    state = defaultState();
    saveState(state);
    document.getElementById('input-name').value = '';
    document.getElementById('input-father').value = '';
    document.getElementById('input-mother').value = '';
    document.querySelector('input[name="gender"][value="m"]').checked = true;
    list.querySelectorAll('input[type="checkbox"]').forEach(function (box, i) {
      box.checked = !!SECTIONS[i].defaultOn;
    });
    render(state);
  });

  render(state);
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', init);
}

if (typeof module !== 'undefined') {
  module.exports = { compose: compose, nameLetters: nameLetters, fillPlaceholders: fillPlaceholders, defaultState: defaultState, buildDocx: buildDocx, wordFileName: wordFileName };
}
