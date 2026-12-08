/* Composition engine + UI for tefilat-beit-haalmin (v0.2).
   Single-person booklet per Shuky's spec (order א–יג). State holds a
   people array so couple mode can be added later; only people[0] is used.
   Pure logic (compose) is testable in node; DOM wiring is guarded. */

var FINAL_LETTERS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };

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

/* Hebrew numeral with geresh/gershayim, e.g. 10 -> י', 15 -> ט"ו, 774 -> תשע"ד. */
function hebrewNumeral(n) {
  if (!n || n < 1) return '';
  var ones = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'];
  var tens = ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'];
  var hundreds = ['', 'ק', 'ר', 'ש', 'ת', 'תק', 'תר', 'תש', 'תת', 'תתק'];
  var s = '';
  while (n >= 1000) { s += 'תתק'; n -= 900; } // not expected for years < 6000
  s += hundreds[Math.floor(n / 100)] || '';
  n %= 100;
  if (n === 15) s += 'טו';
  else if (n === 16) s += 'טז';
  else s += tens[Math.floor(n / 10)] + ones[n % 10];
  if (s.length === 1) return s + "'";
  return s.slice(0, -1) + '"' + s.slice(-1);
}

/* ISO date (yyyy-mm-dd from <input type="date">) -> Hebrew date for the
   cover, e.g. "2014-04-10" -> י' ניסן תשע"ד. Empty/invalid -> ''. */
function hebrewDate(iso) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if (!m) return '';
  var date = new Date(+m[1], +m[2] - 1, +m[3], 12);
  if (isNaN(date.getTime())) return '';
  var parts = new Intl.DateTimeFormat('he-u-ca-hebrew', {
    day: 'numeric', month: 'long', year: 'numeric'
  }).formatToParts(date);
  var day, month, year;
  parts.forEach(function (p) {
    if (p.type === 'day') day = +p.value;
    if (p.type === 'month') month = p.value;
    if (p.type === 'year') year = +p.value;
  });
  if (!day || !month || !year) return '';
  return hebrewNumeral(day) + ' ' + month + ' ' + hebrewNumeral(year - 5000);
}

function personContext(person) {
  person = person || {};
  var gender = person.gender === 'f' ? 'f' : 'm';
  var name = (person.name || '').trim() || (gender === 'f' ? 'פלונית' : 'פלוני');
  var mother = (person.mother || '').trim() || 'פלונית';
  var benBat = gender === 'f' ? 'בת' : 'בן';
  return {
    gender: gender, name: name, mother: mother, benBat: benBat,
    nameMother: name + ' ' + benBat + ' ' + mother,
    fullName: name + ' ' + benBat + ' ' + mother + ' ז"ל',
    hebrewDate: hebrewDate(person.deathDate)
  };
}

function fillPlaceholders(text, ctx) {
  return String(text)
    .replace(/\{\{fullName\}\}/g, ctx.fullName)
    .replace(/\{\{nameMother\}\}/g, ctx.nameMother)
    .replace(/\{\{name\}\}/g, ctx.name)
    .replace(/\{\{mother\}\}/g, ctx.mother)
    .replace(/\{\{benBat\}\}/g, ctx.benBat);
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function fillSegments(segments, ctx) {
  return (segments || []).map(function (seg) {
    var out = { text: fillPlaceholders(seg.text, ctx) };
    if (seg.heading) out.heading = true;
    if (seg.center) out.center = true;
    if (seg.bold) out.bold = true;
    return out;
  });
}

/* Build the booklet. state: { people: [{ name, mother, gender, deathDate }] }
   data: { BOOKLET, PSALMS }. Returns { title, blocks: [...] } with 13 blocks. */
function compose(state, data) {
  var person = (state && state.people && state.people[0]) || {};
  var ctx = personContext(person);
  var B = data.BOOKLET;
  var letters = nameLetters(person.name || '');

  var cover = [
    { text: 'תפילת בית העלמין', cover: true },
    { text: 'לעילוי נשמת', cover: true },
    { text: ctx.name, cover: true, bold: true },
    { text: ctx.benBat, cover: true, bold: true },
    { text: ctx.mother + ' ז"ל', cover: true, bold: true }
  ];
  if (ctx.hebrewDate) cover.push({ text: ctx.hebrewDate, cover: true });
  cover.push({ text: 'ת.נ.צ.ב.ה', cover: true });

  var psalmSegments = letters.length
    ? letters.map(function (letter) {
        return { heading: true, text: 'אות ' + letter + "'" };
      }).reduce(function (acc, seg, i) {
        acc.push(seg, { text: data.PSALMS.psalm119[letters[i]] });
        return acc;
      }, [])
    : [{ text: 'יש למלא את שם הנפטר/ת כדי לכלול את קטעי קי״ט לפי אותיות השם.' }];

  var mishnaSegments = letters.length
    ? letters.reduce(function (acc, letter) {
        var mishna = B.mishnayot[letter];
        if (mishna) acc.push({ heading: true, text: mishna.heading }, { text: mishna.text });
        return acc;
      }, [])
    : [{ text: 'יש למלא את שם הנפטר/ת כדי לכלול את המשניות לפי אותיות השם.' }];

  var blocks = [
    { id: 'cover', title: '', cover: true, segments: cover },
    { id: 'intro', title: 'מבוא:', segments: fillSegments(B.intro, ctx).map(function (s) { s.toc = true; return s; }) },
    { id: 'arriving', title: 'תפילה כשמגיע לבית העלמין', segments: fillSegments(B.arriving[ctx.gender], ctx) },
    { id: 'before-learning', title: B.beforeLearning.title, segments: fillSegments(B.beforeLearning[ctx.gender], ctx) },
    { id: 'petach-eliyahu', title: B.petachEliyahu.title, segments: fillSegments(B.petachEliyahu.segments, ctx) },
    { id: 'psalms-title', title: fillPlaceholders(B.psalmsTitle.title, ctx), segments: fillSegments(B.psalmsTitle.segments, ctx) },
    { id: 'psalm119-name', title: 'אותיות קי״ט לפי השם', segments: psalmSegments },
    { id: 'mishnayot-title', title: fillPlaceholders(B.mishnayotTitle, ctx), segments: [] },
    { id: 'mishnayot-name', title: 'משניות לפי א.ב', segments: mishnaSegments },
    { id: 'neshama-kelim', title: 'אותיות נשמה + מסכת כלים', segments: fillSegments(B.neshamaKelim, ctx) },
    { id: 'pitum', title: B.pitum.title, segments: fillSegments(B.pitum.segments, ctx) },
    { id: 'yehi-ratzon', title: B.yehiRatzon[ctx.gender].title, segments: fillSegments(B.yehiRatzon[ctx.gender].segments, ctx) },
    { id: 'psalm16-hashkavah', title: B.psalm16Hashkavah[ctx.gender].title, segments: fillSegments(B.psalm16Hashkavah[ctx.gender].segments, ctx) }
  ];

  return { title: 'תפילת בית העלמין — לעילוי נשמת ' + ctx.fullName, blocks: blocks };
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


function docxCenteredPara(runs) {
  return '<w:p><w:pPr><w:bidi w:val="1"/><w:jc w:val="center"/></w:pPr>' + runs + '</w:p>';
}

function docxDocumentXml(result) {
  var body = '';
  result.blocks.forEach(function (block) {
    if (block.cover) {
      block.segments.forEach(function (seg) {
        body += docxCenteredPara(docxRun(seg.text, { size: seg.bold ? 80 : 72, bold: !!seg.bold }));
      });
      body += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
      return;
    }
    if (block.title) body += docxPara(docxRun(block.title, { size: 30, bold: true }), 'Heading2');
    block.segments.forEach(function (seg) {
      if (seg.heading) body += docxPara(docxRun(seg.text, { size: 28, bold: true }), 'Heading3');
      else if (seg.center) body += docxCenteredPara(docxRun(seg.text, { size: 32, bold: !!seg.bold }));
      else body += docxPara(docxRun(seg.text, { bold: !!seg.bold }), null);
    });
  });
  // A4, ~2cm margins
  body += '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>';
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:body>' + body + '</w:body></w:document>';
}

/* Build the .docx file bytes for the composed booklet. */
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
  var person = (state && state.people && state.people[0]) || {};
  var name = (person.name || '').trim().replace(/[\\/:*?"<>|]/g, '');
  return name ? 'תפילת-בית-העלמין-' + name + '.docx' : 'תפילת-בית-העלמין.docx';
}

function exportWord(state) {
  var bytes = buildDocx(state, { BOOKLET: BOOKLET, PSALMS: PSALMS });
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
  var cls = 'prayer-section' + (block.cover ? ' cover' : '');
  var html = '<section class="' + cls + '">';
  if (block.title) html += '<h3>' + escapeHtml(block.title) + '</h3>';
  block.segments.forEach(function (seg) {
    if (seg.cover) {
      html += '<p class="cover-line' + (seg.bold ? ' bold' : '') + '">' + escapeHtml(seg.text) + '</p>';
    } else if (seg.heading) {
      html += '<h4>' + escapeHtml(seg.text) + '</h4>';
    } else {
      var classes = [];
      if (seg.center) classes.push('center');
      if (seg.bold) classes.push('bold');
      if (seg.toc) classes.push('toc');
      html += '<p' + (classes.length ? ' class="' + classes.join(' ') + '"' : '') + '>' + escapeHtml(seg.text) + '</p>';
    }
  });
  return html + '</section>';
}

function defaultState() {
  return { people: [{ name: '', mother: '', gender: 'm', deathDate: '' }] };
}

function loadState() {
  try {
    var saved = JSON.parse(localStorage.getItem('tefilat-beit-haalmin') || 'null');
    if (saved && saved.people && saved.people[0]) return saved;
    if (saved && (saved.name || saved.mother)) {
      // migrate v0.1 state (father/enabled no longer used)
      return { people: [{ name: saved.name || '', mother: saved.mother || '',
        gender: saved.gender === 'f' ? 'f' : 'm', deathDate: '' }] };
    }
  } catch (e) { /* ignore */ }
  return defaultState();
}

function saveState(state) {
  try { localStorage.setItem('tefilat-beit-haalmin', JSON.stringify(state)); } catch (e) { /* ignore */ }
}

function render(state) {
  var result = compose(state, { BOOKLET: BOOKLET, PSALMS: PSALMS });
  document.getElementById('preview-body').innerHTML = result.blocks.map(sectionHtml).join('');
}

function init() {
  var state = loadState();
  var person = state.people[0];

  var nameEl = document.getElementById('input-name');
  var motherEl = document.getElementById('input-mother');
  var dateEl = document.getElementById('input-death-date');
  nameEl.value = person.name || '';
  motherEl.value = person.mother || '';
  dateEl.value = person.deathDate || '';
  document.querySelector('input[name="gender"][value="' + (person.gender === 'f' ? 'f' : 'm') + '"]').checked = true;

  function bind(el, key) {
    el.addEventListener('input', function () {
      state.people[0][key] = el.value;
      saveState(state);
      render(state);
    });
  }
  bind(nameEl, 'name');
  bind(motherEl, 'mother');
  bind(dateEl, 'deathDate');
  document.querySelectorAll('input[name="gender"]').forEach(function (radio) {
    radio.addEventListener('change', function () {
      state.people[0].gender = radio.value;
      saveState(state);
      render(state);
    });
  });
  document.getElementById('print-btn').addEventListener('click', function () { window.print(); });
  document.getElementById('word-btn').addEventListener('click', function () { exportWord(state); });
  document.getElementById('reset-btn').addEventListener('click', function () {
    state = defaultState();
    saveState(state);
    nameEl.value = ''; motherEl.value = ''; dateEl.value = '';
    document.querySelector('input[name="gender"][value="m"]').checked = true;
    render(state);
  });

  render(state);
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', init);
}

if (typeof module !== 'undefined') {
  module.exports = { compose: compose, nameLetters: nameLetters, fillPlaceholders: fillPlaceholders,
    hebrewDate: hebrewDate, hebrewNumeral: hebrewNumeral, defaultState: defaultState,
    buildDocx: buildDocx, wordFileName: wordFileName };
}
