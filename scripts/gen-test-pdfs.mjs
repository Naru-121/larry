/**
 * Generates the three documents used by the automated tests.
 *
 *   textbook.pdf  — 12 pages, real headings, running header/footer, an embedded
 *                   colour image, and difficult vocabulary on every page.
 *   normal.pdf    — 2 simple text pages.
 *   scanned.pdf   — a single image-only page (rendered with Chromium) so OCR is
 *                   genuinely required.
 *
 * Run: node scripts/gen-test-pdfs.mjs
 */
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { chromium } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

const outDir = path.resolve('test-pdfs');
fs.mkdirSync(outDir, { recursive: true });

// ---------- tiny PNG encoder (RGB, no filter) ----------
function crc32(buf) {
  let c;
  const table = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (const byte of buf) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function makePng(width, height, pixel) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  let o = 0;
  for (let y = 0; y < height; y++) {
    raw[o++] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixel(x, y);
      raw[o++] = r;
      raw[o++] = g;
      raw[o++] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// A vivid illustration: warm sunset gradient with a dark blue frame and sun.
function illustrationPng() {
  const w = 480;
  const h = 200;
  return makePng(w, h, (x, y) => {
    const frame = x < 6 || y < 6 || x > w - 7 || y > h - 7;
    if (frame) return [22, 33, 62];
    const dx = x - 340;
    const dy = y - 76;
    if (dx * dx + dy * dy < 40 * 40) return [255, 214, 90]; // sun
    const t = y / h;
    return [
      Math.round(240 - t * 60),
      Math.round(110 + t * 60),
      Math.round(40 + t * 20),
    ];
  });
}

// ---------- text helpers ----------
const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 56;
const CONTENT_W = PAGE_W - MARGIN * 2;

async function makeTextPdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const pages = [
    {
      heading: 'Lumen Test Document',
      body: [
        'This is a normal text-based PDF. Every line here is real text drawn by a font,',
        'so PDF.js extracts it with getTextContent(). OCR must not be triggered.',
        'Searching for “liquor” finds this page, and selecting this sentence works.',
        '',
        'A difficult word appears here: litigating.',
        'Another one: juxtaposition. A third: jurisprudence.',
      ],
    },
    {
      heading: 'Second Page',
      body: [
        'The document continues on a second page so paging can be tested.',
        'Epistemology and obfuscate are deliberately unusual words.',
        'The quick brown fox jumps over the lazy dog.',
      ],
    },
  ];

  for (const spec of pages) {
    const page = doc.addPage([PAGE_W, PAGE_H]);
    page.drawText(spec.heading, { x: MARGIN, y: PAGE_H - 96, size: 24, font: bold, color: rgb(0.08, 0.1, 0.15) });
    let y = PAGE_H - 140;
    for (const line of spec.body) {
      if (line) page.drawText(line, { x: MARGIN, y, size: 11, font, color: rgb(0.12, 0.14, 0.18) });
      y -= 20;
    }
    page.drawText('Lumen test suite — normal text PDF', {
      x: MARGIN, y: 40, size: 8, font, color: rgb(0.45, 0.47, 0.5),
    });
  }

  const bytes = await doc.save();
  fs.writeFileSync(path.join(outDir, 'normal.pdf'), bytes);
  console.log('wrote normal.pdf', bytes.length, 'bytes,', pages.length, 'pages');
}

// ---------- textbook ----------
const CHAPTERS = [
  {
    title: 'Foundations of Applied Epistemology',
    sections: [
      {
        title: '1.1 What Counts as Knowledge',
        paragraphs: [
          'Epistemology is the study of knowledge, justification, and belief. A jurisprudence of evidence asks which testimony a careful reader should trust, and why an intransigent interlocutor may still be persuaded by a well-formed argument.',
          'The perspicacious reader notices that obfuscation is often a rhetorical strategy rather than an accident. When a writer is garrulous but imprecise, the apparent magnanimity of the prose can conceal a paucity of argument.',
          'We begin with a simple claim: a belief is justified when it is supported by evidence that a diligent inquirer could, in principle, examine. This criterion is deliberately fallible, and its fallibility is a feature rather than a defect.',
        ],
      },
      {
        title: '1.2 Testimony and Trust',
        paragraphs: [
          'Testimony transmits knowledge only when the speaker is both competent and sincere. A sanguine reader may overestimate the reliability of a mellifluous narrator, while a querulous reader may dismiss a diffident expert who happens to be right.',
          'The remedy is not cynicism but calibration. Calibration requires us to distinguish the confidence of a claim from the evidence supporting it, a distinction that lachrymose rhetoric frequently blurs.',
        ],
      },
    ],
  },
  {
    title: 'The Architecture of Argument',
    sections: [
      {
        title: '2.1 Premises, Inferences, and Warrants',
        paragraphs: [
          'An argument is a structure of premises offered in support of a conclusion. The warrant is the principle that licenses the inference; without it, the premises may be true while the conclusion remains unsupported.',
          'Consider a profligate policy that promises immediate benefits while deferring every cost. The warrant — that deferred costs do not matter — is rarely stated, which is precisely why it deserves scrutiny.',
          'Supercilious objections often attack the person rather than the warrant. A rigorous reader separates the two, because a pusillanimous author may still have a valid argument.',
        ],
      },
      {
        title: '2.2 Fallacies of Compression',
        paragraphs: [
          'Compression is necessary in any summary, but it becomes a fallacy when the compressed claim is presented as the original. The effulgent prose of a preface may disappear entirely from a précis, leaving an assertion without its qualifications.',
          'Readers should therefore keep a margin for uncertainty. A summary that admits its omissions is more trustworthy than one that conceals them.',
        ],
      },
    ],
  },
  {
    title: 'Evidence in Practice',
    sections: [
      {
        title: '3.1 Observation and Measurement',
        paragraphs: [
          'Measurement converts qualities into quantities, and every conversion embeds a choice. The choice is not innocent: it determines which differences become visible and which are quietly erased.',
          'A ubiquitous error is to treat an instrument as neutral. Instruments are theories made material, and a theory that is obfuscated by jargon is no less a theory for being difficult to read.',
        ],
      },
      {
        title: '3.2 The Problem of Selective Attention',
        paragraphs: [
          'Selective attention is not a moral failing; it is a condition of perception. The disciplined reader compensates by returning to the text, by checking the sentence against its neighbours, and by asking what the author chose not to discuss.',
          'This habit of return is the practical core of jurisprudence: a decision is justified when its reasons can survive a second reading.',
        ],
      },
    ],
  },
  {
    title: 'Writing and Revision',
    sections: [
      {
        title: '4.1 Clarity as an Ethical Demand',
        paragraphs: [
          'Clarity is not merely aesthetic. An obscure sentence shifts the burden of interpretation onto the reader, and that shift is a small transfer of power. Magnanimous writers reduce that burden wherever they can.',
          'The intransigent defender of jargon will insist that complexity is inseparable from depth. Sometimes that is true; more often it is a convenient excuse.',
        ],
      },
      {
        title: '4.2 Revision as Inquiry',
        paragraphs: [
          'Revision is the stage at which we discover what we actually meant. A perspicacious editor reads for the argument rather than the prose, and marks the places where the two diverge.',
          'The final test of a paragraph is whether a patient reader could reconstruct the reasoning without consulting the author. If not, the paragraph is not yet finished.',
        ],
      },
    ],
  },
  {
    title: 'Interpretation and Charitable Reading',
    sections: [
      {
        title: '5.1 The Principle of Charity',
        paragraphs: [
          'To read charitably is to attribute to an author the strongest version of the argument the text will bear. Charity is not credulity: it demands that we first understand a claim before we dispute it.',
          'An obdurate critic may treat every ambiguity as a contradiction. The charitable reader treats ambiguity as an invitation to reconstruct the missing premise, then asks whether the reconstruction is defensible.',
          'This practice is especially valuable with translated texts, where a single word may carry connotations that no English equivalent preserves. The magnanimous translator adds a note; the careless one adds an error.',
        ],
      },
      {
        title: '5.2 Reading Against the Grain',
        paragraphs: [
          'Charity does not require agreement. Reading against the grain means asking whose interests a text serves, which voices it omits, and what it would look like from the position of those it excludes.',
          'A perspicacious reader can hold both attitudes at once: reconstruct the argument generously, then subject it to an unsparing critique. The two movements are complementary rather than contradictory.',
        ],
      },
    ],
  },
  {
    title: 'Public Reasoning and Its Limits',
    sections: [
      {
        title: '6.1 Reasons We Can Share',
        paragraphs: [
          'Public reason asks for arguments that others could accept without converting to your comprehensive doctrine. It is a demanding ideal, and its demands are procedural rather than substantive.',
          'The ideal is frequently invoked to silence marginalized speakers, which is a misuse. A demand for shareable reasons should expand the audience for an argument, not narrow the range of people allowed to make one.',
        ],
      },
      {
        title: '6.2 When Deference Is Rational',
        paragraphs: [
          'Deference to expertise is rational when the cost of independent verification is high and the expert community is genuinely accountable. Deference becomes credulity when accountability disappears.',
          'A healthy institution therefore invests in redundancy: multiple reviewers, published methods, and a presumption that claims can be checked. Redundancy is expensive, and its absence is invisible until something fails.',
        ],
      },
    ],
  },
];

function wrap(text, font, size, maxWidth) {
  const words = text.split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

async function makeTextbookPdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);
  const image = await doc.embedPng(illustrationPng());

  const pageSpecs = [];
  for (const chapter of CHAPTERS) {
    for (const section of chapter.sections) {
      pageSpecs.push({ chapter, section });
    }
  }

  const total = pageSpecs.length;
  let imagePlaced = false;

  pageSpecs.forEach((spec, index) => {
    const page = doc.addPage([PAGE_W, PAGE_H]);

    // Running header + footer (identical shape on every page; the converter
    // should detect and remove them).
    page.drawText('THE LUMEN HANDBOOK OF APPLIED REASONING', {
      x: MARGIN, y: PAGE_H - 36, size: 8, font: bold, color: rgb(0.35, 0.37, 0.42),
    });
    page.drawText(`Chapter ${CHAPTERS.indexOf(spec.chapter) + 1} · ${spec.chapter.title}`, {
      x: MARGIN, y: 34, size: 8, font, color: rgb(0.42, 0.44, 0.48),
    });
    page.drawText(`Page ${index + 1} of ${total}`, {
      x: PAGE_W - MARGIN - 64, y: 34, size: 8, font, color: rgb(0.42, 0.44, 0.48),
    });

    let y = PAGE_H - 78;

    if (index === 0) {
      page.drawText('The Lumen Handbook', {
        x: MARGIN, y, size: 30, font: bold, color: rgb(0.07, 0.09, 0.14),
      });
      y -= 26;
      page.drawText('A practical introduction to reading, evidence and argument', {
        x: MARGIN, y, size: 12, font: italic, color: rgb(0.3, 0.33, 0.38),
      });
      y -= 30;

      const imgW = CONTENT_W;
      const imgH = (image.height / image.width) * imgW;
      page.drawImage(image, { x: MARGIN, y: y - imgH, width: imgW, height: imgH });
      y -= imgH + 10;
      page.drawText('Figure 1. A warm-toned illustration used to verify that smart invert leaves images unchanged.', {
        x: MARGIN, y, size: 8, font: italic, color: rgb(0.4, 0.42, 0.46),
      });
      y -= 26;
      imagePlaced = true;
    }

    page.drawText(spec.section.title, {
      x: MARGIN, y, size: 17, font: bold, color: rgb(0.1, 0.12, 0.18),
    });
    y -= 26;

    for (const paragraph of spec.section.paragraphs) {
      for (const line of wrap(paragraph, font, 10.5, CONTENT_W)) {
        if (y < 70) break;
        page.drawText(line, { x: MARGIN, y, size: 10.5, font, color: rgb(0.13, 0.15, 0.2) });
        y -= 15.2;
      }
      y -= 9;
    }

    if (index === 2) {
      y -= 4;
      page.drawText('Key terms', { x: MARGIN, y, size: 12, font: bold, color: rgb(0.1, 0.12, 0.18) });
      y -= 17;
      for (const term of ['epistemology — the study of knowledge and justification', 'jurisprudence — the theory or philosophy of law', 'obfuscation — the act of making something unclear']) {
        page.drawText(`•  ${term}`, { x: MARGIN + 6, y, size: 10, font, color: rgb(0.13, 0.15, 0.2) });
        y -= 15;
      }
    }
  });

  if (!imagePlaced) throw new Error('illustration missing');

  const bytes = await doc.save();
  fs.writeFileSync(path.join(outDir, 'textbook.pdf'), bytes);
  console.log('wrote textbook.pdf', bytes.length, 'bytes,', total, 'pages');
}

// ---------- scanned ----------
async function makeScannedPdf() {
  const browser = await chromium.launch();
  const browserPage = await browser.newPage({ viewport: { width: 1275, height: 1650 }, deviceScaleFactor: 1 });
  await browserPage.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
    html, body { margin: 0; padding: 0; background: #fff; }
    .page {
      width: 1275px; height: 1650px; background: #fdfdfb; box-sizing: border-box;
      padding: 120px 110px; font-family: Georgia, "Times New Roman", serif; color: #111;
      /* Slight grey tint simulates a scan without hurting OCR contrast. */
    }
    h1 { font-size: 66px; margin: 0 0 28px; letter-spacing: 1px; }
    h2 { font-size: 40px; margin: 46px 0 18px; }
    p { font-size: 31px; line-height: 1.65; margin: 0 0 26px; }
    .stamp { margin-top: 60px; font-size: 26px; color: #333; border-top: 3px solid #333; padding-top: 20px; }
  </style></head><body><div class="page">
    <h1>SCANNED DOCUMENT</h1>
    <p>This page exists only as pixels. There is no text layer, so a PDF reader must run optical character recognition before it can search, select, or explain the content.</p>
    <h2>On Jurisprudence</h2>
    <p>The jurisprudence of epistemology asks how courts should reason about testimony that is uncertain. An intransigent witness may still be sincere, and a perspicacious judge will separate the reliability of a claim from the confidence with which it is delivered.</p>
    <p>Obfuscation in a legal opinion is rarely accidental. When a passage is garrulous and vague, the reader should ask which premise the author prefers not to state.</p>
    <h2>Instructions for the Reader</h2>
    <p>Select this sentence with the mouse. If the text can be selected, the OCR layer is working. Search for the word jurisprudence to confirm that the recognised words are indexed.</p>
    <div class="stamp">Lumen OCR test page — generated image, no embedded text.</div>
  </div></body></html>`);
  const png = await browserPage.screenshot({ type: 'png' });
  await browser.close();

  const doc = await PDFDocument.create();
  const image = await doc.embedPng(png);
  const page = doc.addPage([PAGE_W, PAGE_H]);
  page.drawImage(image, { x: 0, y: 0, width: PAGE_W, height: PAGE_H });

  const bytes = await doc.save();
  fs.writeFileSync(path.join(outDir, 'scanned.pdf'), bytes);
  console.log('wrote scanned.pdf', bytes.length, 'bytes, image', png.length, 'bytes');
}

await makeTextPdf();
await makeTextbookPdf();
await makeScannedPdf();
console.log('done');
