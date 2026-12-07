// ==========================================================================
// ทดสอบการรองรับมือถือและแท็บเล็ต
// ==========================================================================
//
// ทำไมต้องมีเทสต์ให้เรื่องนี้
// -----------------------
// กฎพวกนี้พังแบบ "ยังใช้งานได้บนคอม แต่ใช้ไม่ได้เลยบนมือถือ" ซึ่งคนเขียนโค้ด
// บนจอคอมไม่มีทางเห็น  ตัวอย่างที่เคยเจอจริงในโปรเจกต์นี้
//
//   · touch-action ไม่ได้ตั้ง -> เบราว์เซอร์แย่งท่าลากไปทำ "ดึงเพื่อรีเฟรช"
//     แผ่นเลื่อนจึงขยับไม่ได้เลยบนมือถือ ทั้งที่บนคอมลากด้วยเมาส์ได้ปกติ
//   · ไม่เว้น safe-area -> แถบเมนูไปอยู่ใต้แถบโฮมของ iPhone กดไม่โดน
//   · แถบหัวล้นที่ความกว้าง 901-1023 px ซึ่งเป็นช่วงที่ไม่มีใครเปิดดู
import fs from 'node:fs';
import path from 'node:path';

const SRC = path.join(process.cwd(), 'src');
const read = (p) => fs.readFileSync(path.join(SRC, p), 'utf8');
const stripCss = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '');

const css = stripCss(read('index.css'));
const work = read('components/layout/WorkArea.jsx');

let pass = 0;
let fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) pass += 1;
  else {
    fail += 1;
    console.log(`  ล้มเหลว  ${name} ${detail}`);
  }
};
const head = (t) => console.log(`\n${t}`);

/** ดึงเนื้อในของ @media block ที่ขึ้นต้นด้วยข้อความที่ระบุ */
function mediaBlock(prefix) {
  const i = css.indexOf(prefix);
  if (i < 0) return '';
  let depth = 0;
  let start = -1;
  for (let j = i; j < css.length; j += 1) {
    if (css[j] === '{') {
      depth += 1;
      if (depth === 1) start = j + 1;
    } else if (css[j] === '}') {
      depth -= 1;
      if (depth === 0) return css.slice(start, j);
    }
  }
  return '';
}

const mobile = mediaBlock('@media (max-width: 900px)');
const tablet = mediaBlock('@media (min-width: 901px) and (max-width: 1180px)');
const touch = mediaBlock('@media (hover: none) and (pointer: coarse)');

console.log('='.repeat(74));
console.log('  การรองรับมือถือและแท็บเล็ต');
console.log('='.repeat(74));

// ===========================================================================
head('1. แผ่นเลื่อนต้องลากปรับความสูงได้');
// ===========================================================================
{
  /*
    ต้องใช้ pointer events ไม่ใช่ touch หรือ mouse แยกกัน

    touch กับ mouse ให้ลำดับ event ต่างกัน ถ้าเขียนแยกจะได้พฤติกรรมคนละแบบ
    ระหว่างมือถือกับไอแพดที่ต่อเมาส์/ทัชแพดไว้
  */
  ['onPointerDown', 'onPointerMove', 'onPointerUp', 'onPointerCancel'].forEach((h) => {
    ok(`หัวแผงรับ ${h}`, work.includes(h), '');
  });
  ok('จับ pointer ไว้ระหว่างลาก (นิ้วเลื่อนออกนอกหัวแผงได้)',
    work.includes('setPointerCapture'));

  ok('แยก "แตะ" ออกจาก "ลาก" ด้วยระยะขั้นต่ำ',
    /TAP_SLOP_PX/.test(work) && /moved\s*<\s*TAP_SLOP_PX/.test(work));
  ok('ปล่อยแล้วดูดเข้าระดับที่ใกล้ที่สุด', /SNAP_RATIOS/.test(work) && /reduce/.test(work));
  ok('จำกัดความสูงไม่ให้เกินขอบ', /clampH/.test(work));
  ok('เหลือที่ให้เห็นแผนที่เสมอ แม้กางเต็มที่',
    /SNAP_RATIOS\s*=\s*\[[^\]]*0\.8[0-9]/.test(work), (work.match(/SNAP_RATIOS = \[[^\]]*\]/) || [''])[0]);
  ok('คำนวณใหม่เมื่อหมุนจอ', work.includes('orientationchange'));
  ok('ปรับด้วยคีย์บอร์ดได้ (ArrowUp/ArrowDown)',
    work.includes('ArrowUp') && work.includes('ArrowDown'));
  ok('บอกสถานะให้สกรีนรีดเดอร์ (role=slider + aria-valuenow)',
    work.includes("role={narrow ? 'slider'") && work.includes('aria-valuenow'));

  // ปุ่มในหัวแผงต้องยังกดได้ ไม่ใช่กลายเป็นจุดเริ่มลาก
  ok('ปุ่มในหัวแผงไม่ถูกจับเป็นการลาก', /closest\(['"]button['"]\)/.test(work));
}

// ===========================================================================
head('2. เบราว์เซอร์ต้องไม่แย่งท่าลากไปทำอย่างอื่น');
// ===========================================================================
{
  /*
    บั๊กที่เจอบ่อยที่สุดของ bottom sheet บนมือถือ

    ถ้าไม่ตั้ง touch-action เบราว์เซอร์จะเอาการลากขึ้น-ลงไปทำ "ดึงเพื่อรีเฟรช"
    หรือเลื่อนหน้าทั้งหน้าแทน แล้วแผ่นจะขยับไม่ได้เลย — และอาการนี้ไม่เกิด
    บนคอมที่ลากด้วยเมาส์ จึงหลุดการทดสอบด้วยตาไปได้ง่ายมาก
  */
  ok('หัวแผงคุมการลากเอง (touch-action: none)',
    /\.side-panel-head\s*\{[^}]*touch-action:\s*none/.test(mobile), '');
  ok('เนื้อในแผ่นยังเลื่อนตามแนวตั้งได้ (touch-action: pan-y)',
    /\.side-panel-body\s*\{[^}]*touch-action:\s*pan-y/.test(mobile), '');
  ok('ระหว่างลากไม่มี transition (ไม่งั้นแผ่นไล่นิ้วไม่ทัน)',
    /\.side-panel\.is-dragging\s*\{[^}]*transition:\s*none/.test(mobile));
  ok('ห้ามเลือกข้อความตอนลาก', /user-select:\s*none/.test(mobile));

  // ขีดจับต้องใหญ่พอให้เห็นว่าลากได้
  const grip = (mobile.match(/\.side-panel-head::before\s*\{([^}]*)\}/) || [])[1] || '';
  const w = Number((grip.match(/width:\s*(\d+)px/) || [])[1]);
  const h = Number((grip.match(/height:\s*(\d+)px/) || [])[1]);
  ok('ขีดจับกว้างพอให้เห็น (>= 40px)', w >= 40, String(w));
  ok('ขีดจับหนาพอให้เห็น (>= 4px)', h >= 4, String(h));
}

// ===========================================================================
head('3. ขอบจอที่ระบบจองไว้ (รอยบาก · แถบโฮม)');
// ===========================================================================
{
  /*
    iPhone รุ่นมีแถบโฮมจองพื้นที่ขอบล่างไว้ ถ้าวางปุ่มทับตรงนั้น การปัดขึ้น
    จะกลายเป็นปิดแอปแทนที่จะกดปุ่ม  env() คืน 0 บนเครื่องที่ไม่มี จึงใส่ได้
    ทุกเครื่องโดยไม่กระทบจอคอม
  */
  ok('กรอบแอปเว้น safe-area ครบสี่ด้าน',
    /\.app-shell\s*\{[^}]*env\(safe-area-inset-top\)/.test(css)
    && /\.app-shell\s*\{[^}]*env\(safe-area-inset-bottom\)/.test(css)
    && /\.app-shell\s*\{[^}]*env\(safe-area-inset-left\)/.test(css)
    && /\.app-shell\s*\{[^}]*env\(safe-area-inset-right\)/.test(css));

  ok('แถบเมนูลอยบนมือถือพ้นแถบโฮม',
    /\.nav-tabs\s*\{[^}]*bottom:[^;]*env\(safe-area-inset-bottom\)/.test(mobile), '');

  /*
    100dvh ไม่ใช่ 100vh

    บน iOS แถบ URL ยุบ-กางตอนเลื่อน  100vh นับรวมพื้นที่ใต้แถบนั้นเสมอ
    ผลคือท้ายหน้าถูกแถบ URL บังตลอดเวลา
  */
  ok('ความสูงหน้าใช้ 100dvh', /\.app-shell\s*\{[^}]*height:\s*100dvh/.test(css));
}

// ===========================================================================
head('4. ช่วงแท็บเล็ต (901-1180 px)');
// ===========================================================================
{
  /*
    ช่วงนี้คือ iPad แนวนอน · iPad Pro 12.9 แนวตั้ง · หน้าต่างครึ่งจอ
    กว้างพอใช้แผงข้าง แต่แถบหัวแสดงทุกอย่างเต็มไม่พอ

    วัดแล้ว: เมนู 6 แท็บชื่อเต็ม 610 + แบรนด์ 125 + ปุ่มสถานะ 150 = 917 px
    เกินที่ว่างของจอ 960 px
  */
  ok('มีช่วงแท็บเล็ตแยกไว้', tablet.length > 0);
  ok('ลดความกว้างแผงข้างคืนที่ให้แผนที่', /--panel-w:\s*3[0-2]\dpx/.test(tablet), tablet.slice(0, 80));
  ok('ซ่อนชื่อแบรนด์ (โลโก้บอกตัวเองอยู่แล้ว)', /\.brand-text\s*\{\s*display:\s*none/.test(tablet));
  ok('สลับมาใช้ชื่อแท็บแบบย่อ',
    /\.nav-tab-short\s*\{\s*display:\s*inline/.test(tablet)
    && /\.nav-tab-full\s*\{\s*display:\s*none/.test(tablet));
}

// ===========================================================================
head('5. จอสัมผัสที่ใช้โครงเดสก์ท็อป (ไอแพด)');
// ===========================================================================
{
  // นิ้วไม่มี hover — สไตล์ :hover จะค้างหลังแตะจนกว่าจะไปแตะที่อื่น
  ok('มีช่วงสำหรับจอสัมผัสโดยเฉพาะ', touch.length > 0);
  ok('ปิดสไตล์ hover ที่ค้างหลังแตะ', /:hover[^{]*\{[^}]*background:\s*inherit/.test(touch));
  ok('ขยายเป้ากดเมื่อใช้นิ้ว', /min-height:\s*3[0-9]px/.test(touch) || /width:\s*3[0-9]px/.test(touch));
}

// ===========================================================================
head('6. ทุกหน้าที่มีแผนที่ใช้โครงเดียวกัน');
// ===========================================================================
{
  /*
    ถ้าหน้าไหนไม่ได้ใช้ WorkArea มันจะไม่ได้แผ่นเลื่อนไปด้วย แล้วบนมือถือ
    หน้านั้นจะใช้ไม่ได้เลย — ซึ่งเป็นสิ่งที่เกิดขึ้นจริงกับหน้าส่งของกับ
    ลาดตระเวนตอนเพิ่งเขียนเสร็จ ถ้าไม่ได้ตั้งใจใช้ตัวเดียวกันตั้งแต่แรก
  */
  ['pages/PlannerPage.jsx', 'pages/DeliveryPage.jsx', 'pages/PatrolPage.jsx', 'pages/StatusPage.jsx']
    .forEach((p) => {
      const src = read(p);
      const name = p.split('/').pop();
      ok(`${name} ใช้ WorkArea`, /<WorkArea/.test(src) && /from '.*layout\/WorkArea'/.test(src));
    });

  // แผ่นเลื่อนต้องไม่กลับไปใช้ความสูงตายตัวสามระดับอีก
  ok('ไม่มีคลาสความสูงตายตัว is-half / is-full เหลืออยู่',
    !/\.side-panel\.is-half/.test(css) && !/\.side-panel\.is-full/.test(css));
}

// ===========================================================================
head('7. ไม่มีอะไรดันจอให้เลื่อนแนวนอน');
// ===========================================================================
{
  /*
    การเลื่อนแนวนอนทั้งหน้าคืออาการที่ทำให้แอปดู "พัง" บนมือถือทันที
    ตัวการคือความกว้างตายตัวที่กว้างกว่าจอ  จอแคบสุดที่รองรับคือ 360 px
  */
  const mobileWidths = [...mobile.matchAll(/(?:^|[;{\s])width:\s*(\d{3,})px/g)]
    .map((m) => Number(m[1]))
    .filter((w) => w > 360);
  ok('ไม่มีความกว้างตายตัวเกิน 360 px ในช่วงมือถือ',
    mobileWidths.length === 0, mobileWidths.join(','));

  const minWidths = [...mobile.matchAll(/min-width:\s*(\d{3,})px/g)]
    .map((m) => Number(m[1]))
    .filter((w) => w > 360);
  ok('ไม่มี min-width เกินความกว้างจอ', minWidths.length === 0, minWidths.join(','));

  // ตารางกับแถบเครื่องมือที่กว้างเกินต้องเลื่อนในกล่องตัวเอง ไม่ใช่ดันทั้งหน้า
  ok('แถบเครื่องมือแผนที่เลื่อนในตัวเอง',
    /\.maptool-bar\s*\{[^}]*overflow-x:\s*auto/.test(css));
  ok('แถบ HUD เลื่อนในตัวเอง', /\.hud\s*\{[^}]*overflow-x:\s*auto/.test(css));
}

console.log(`\n${'='.repeat(74)}`);
console.log(`ผลรวม: ผ่าน ${pass} / ล้มเหลว ${fail}`);
console.log('='.repeat(74));
process.exit(fail ? 1 : 0);
