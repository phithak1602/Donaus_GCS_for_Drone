// ==========================================================================
// ทดสอบกฎ "ไม่มีมุมคมในระบบ"
// ==========================================================================
//
// ทำไมต้องมีเทสต์ให้เรื่องหน้าตา
// ---------------------------
// กฎข้อนี้พังง่ายมากและพังแบบเงียบ ๆ  คนเพิ่มปุ่มใหม่แล้วลืมใส่รัศมี
// หรือก๊อปสไตล์เก่าที่ฮาร์ดโค้ด borderRadius: '8px' มาใช้ — build ผ่าน
// lint ผ่าน เทสต์ลอจิกผ่านหมด แล้วมุมเหลี่ยมโดดอยู่มุมเดียวของหน้าจอ
//
// ไฟล์นี้อ่านซอร์สตรง ๆ แล้วบังคับกฎที่ตกลงกันไว้ ไม่ได้เรนเดอร์อะไร
// จึงเร็วและไม่ต้องพึ่งเบราว์เซอร์
import fs from 'node:fs';
import path from 'node:path';

const SRC = path.join(process.cwd(), 'src');
const css = fs.readFileSync(path.join(SRC, 'index.css'), 'utf8');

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

/** ไฟล์ .jsx ทั้งหมดใน src */
function jsxFiles(dir = SRC, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) jsxFiles(p, out);
    else if (e.name.endsWith('.jsx')) out.push(p);
  }
  return out;
}
const files = jsxFiles();
const rel = (p) => path.relative(SRC, p).replace(/\\/g, '/');

/** ตัดคอมเมนต์ออกก่อนตรวจ ไม่งั้นตัวอย่างในคอมเมนต์จะทำให้เทสต์ล้ม */
const stripCssComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '');
const stripJsComments = (t) => t
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/[^\n]*/g, '$1');

const cssCode = stripCssComments(css);

console.log('='.repeat(74));
console.log('  กฎการออกแบบ: ไม่มีมุมคมในระบบ');
console.log('='.repeat(74));

// ===========================================================================
head('1. สเกลมุมโค้งครบและไล่ขึ้นตามลำดับ');
// ===========================================================================
{
  const tokens = ['--rad-xs', '--rad-sm', '--rad-md', '--rad-lg', '--rad-xl', '--rad-pill'];
  const val = {};
  tokens.forEach((t) => {
    const m = cssCode.match(new RegExp(`${t}:\\s*(\\d+)px`));
    val[t] = m ? Number(m[1]) : null;
    ok(`มีโทเคน ${t}`, val[t] !== null);
  });

  // ไล่ขึ้นจริง ถ้าสองขั้นเท่ากันก็ไม่ใช่สเกล และกล่องที่ซ้อนกันจะดูมุมบวม
  const ladder = ['--rad-xs', '--rad-sm', '--rad-md', '--rad-lg', '--rad-xl'];
  for (let i = 0; i < ladder.length - 1; i += 1) {
    ok(`${ladder[i]} < ${ladder[i + 1]}`,
      val[ladder[i]] < val[ladder[i + 1]], `${val[ladder[i]]} vs ${val[ladder[i + 1]]}`);
  }
  // ขั้นเล็กสุดต้องโค้งพอให้มองเห็นว่าโค้ง — 4px หรือน้อยกว่ายังอ่านเป็นเหลี่ยม
  ok('ขั้นเล็กสุดโค้งพอให้เห็น (>= 5px)', val['--rad-xs'] >= 5, String(val['--rad-xs']));
  ok('--rad-pill เป็นค่าโค้งสุด', /--rad-pill:\s*999px/.test(cssCode));
}

// ===========================================================================
head('2. ไม่มี border-radius: 0 ที่ทำให้กล่องกลายเป็นสี่เหลี่ยมมุมคม');
// ===========================================================================
{
  /*
    ยอมให้เหลือได้เฉพาะรูปแบบ "โค้งบางมุม" เช่นปุ่มซูมตัวบน/ตัวล่างของ Leaflet
    ที่ต่อกันเป็นกลุ่มเดียว — มุมที่เป็น 0 คือมุมที่ชนกับปุ่มอีกตัว ไม่ได้โผล่
    ให้เห็นจริง  ที่ห้ามคือ `border-radius: 0` หรือ `0 0 0 0` ทั้งสี่มุม
  */
  const all = [...cssCode.matchAll(/border-radius:\s*([^;}]+)[;}]/g)].map((m) => m[1].trim());
  const flat = all.filter((v) => /^0(px)?(\s+0(px)?){0,3}\s*(!important)?$/.test(v));
  ok('ไม่มี border-radius ที่เป็นศูนย์ทั้งสี่มุม', flat.length === 0, flat.join(' | '));

  // กล่องระดับโครงหน้าต้องมีรัศมีทุกใบ
  const shell = [
    ['.app-topbar', 'แถบหัว'],
    ['.hud', 'แถบ HUD'],
    ['.workspace-map', 'กรอบแผนที่'],
    ['.side-panel', 'แผงข้าง'],
  ];
  shell.forEach(([sel, name]) => {
    const m = cssCode.match(new RegExp(`\\${sel}\\s*\\{([^}]*)\\}`));
    ok(`${name} (${sel}) มีมุมโค้ง`, !!m && /border-radius/.test(m[1]));
  });

  // กรอบแผนที่ต้องตัดเนื้อใน ไม่งั้นไทล์สี่เหลี่ยมของ Leaflet จะยื่นพ้นมุม
  const mapRule = cssCode.match(/\.workspace-map\s*\{([^}]*)\}/);
  ok('กรอบแผนที่ตัดเนื้อในตามมุมโค้ง (overflow: hidden)',
    !!mapRule && /overflow:\s*hidden/.test(mapRule[1]));

  // แผงข้างต้องตัดเนื้อใน เพราะหัวแผงกับท้ายแผงมีพื้นสีต่างจากตัวแผง
  const panelRule = cssCode.match(/\.side-panel\s*\{([^}]*)\}/);
  ok('แผงข้างตัดเนื้อในตามมุมโค้ง (overflow: hidden)',
    !!panelRule && /overflow:\s*hidden/.test(panelRule[1]));
}

// ===========================================================================
head('3. คอนโทรลของระบบปฏิบัติการต้องถูกวาดใหม่');
// ===========================================================================
{
  /*
    ช่องติ๊ก · แถบเลื่อน · กล่องเลือก ถูกวาดโดย OS ซึ่งไม่สนใจ border-radius
    ที่เราตั้งไว้  ทางเดียวที่จะได้มุมโค้งคือปิด appearance แล้ววาดเองทั้งตัว
  */
  ok('ช่องติ๊กปิด appearance ของระบบ',
    /\.check-row input\[type="checkbox"\]\s*\{[^}]*appearance:\s*none/.test(cssCode));
  ok('ช่องติ๊กมีมุมโค้ง',
    /\.check-row input\[type="checkbox"\]\s*\{[^}]*border-radius/.test(cssCode));
  ok('แถบเลื่อนปิด appearance ของระบบ',
    /input\[type="range"\]\s*\{[^}]*appearance:\s*none/.test(cssCode));
  ok('รางแถบเลื่อนมีมุมโค้ง (WebKit)',
    /::-webkit-slider-runnable-track\s*\{[^}]*border-radius/.test(cssCode));
  ok('รางแถบเลื่อนมีมุมโค้ง (Firefox)',
    /::-moz-range-track\s*\{[^}]*border-radius/.test(cssCode));
  ok('กล่องเลือกปิด appearance แล้ววาดลูกศรเอง',
    /select\.donaus-input\s*\{[^}]*appearance:\s*none/.test(cssCode)
    && /select\.donaus-input\s*\{[^}]*background-image/.test(cssCode));

  /*
    appearance: 'auto' คือการสั่งให้ OS วาดกล่องกลับมา ซึ่งทิ้งรัศมีของเราทิ้ง
    เคยมีอยู่ใน ConnectionModal กับ RtkPage เพื่อเอาลูกศรของ select คืนมา
    ตอนนี้วาดลูกศรเองแล้ว จึงไม่ต้องใช้อีก และต้องไม่กลับมา
  */
  const withAuto = files.filter((f) => /appearance:\s*'auto'/.test(stripJsComments(fs.readFileSync(f, 'utf8'))));
  ok("ไม่มีไฟล์ใดใช้ appearance: 'auto'", withAuto.length === 0, withAuto.map(rel).join(', '));
}

// ===========================================================================
head('4. JSX ต้องใช้โทเคนรัศมี ไม่ฮาร์ดโค้ดตัวเลข');
// ===========================================================================
{
  /*
    ค่าที่ฮาร์ดโค้ดคือที่มาของมุมที่ไม่เท่ากันทั้งระบบ  ของเดิมมี 12px 10 8px
    6 4px 3px ปนกันอยู่ราว 20 จุด ซึ่งเป็นตัวเลขที่ไม่ตรงกับสเกลไหนเลย
    อนุญาตเฉพาะ '50%' (วงกลม) และ 999/9999 (แคปซูล) ที่สื่อความหมายชัดในตัว
  */
  const bad = [];
  files.forEach((f) => {
    const code = stripJsComments(fs.readFileSync(f, 'utf8'));
    for (const m of code.matchAll(/borderRadius:\s*('[^']*'|"[^"]*"|[\d.]+)/g)) {
      const v = m[1].replace(/['"]/g, '').trim();
      if (v.startsWith('var(--rad-')) continue;
      if (v === '50%' || v === '999' || v === '9999' || v === '999px') continue;
      bad.push(`${rel(f)}: ${v}`);
    }
  });
  ok('ไม่มี borderRadius ที่ฮาร์ดโค้ดใน JSX', bad.length === 0, bad.join(' | '));
}

// ===========================================================================
head('5. ไม่มีแถบเน้นขอบหนาและเส้นคั่นแข็ง');
// ===========================================================================
{
  /*
    แถบเน้นด้านเดียวที่หนากว่าขอบปกติ (เช่น borderLeft: 4px) ไล่กับส่วนโค้ง
    ของมุมไม่ได้ — ปลายแถบจะเป็นมุมตัดสองปลายเสมอ ไม่ว่ากล่องจะโค้งแค่ไหน
    ใช้ inset box-shadow แทน เพราะมันโค้งตามกล่องให้เอง
  */
  const stripes = [];
  files.forEach((f) => {
    const code = stripJsComments(fs.readFileSync(f, 'utf8'));
    for (const m of code.matchAll(/border(Left|Right|Top|Bottom):\s*[`'"]\s*([2-9]|\d\d)px/g)) {
      stripes.push(`${rel(f)}: border${m[1]} ${m[2]}px`);
    }
  });
  ok('ไม่มีแถบเน้นขอบหนาใน JSX', stripes.length === 0, stripes.join(' | '));

  // เส้นคั่นที่ลากชนขอบการ์ด ใช้ pseudo-element ปลายมนแทน border
  ['.section-divider', '.total-row', '.fold-body'].forEach((sel) => {
    const m = cssCode.match(new RegExp(`\\${sel}::before\\s*\\{([^}]*)\\}`));
    ok(`${sel} ใช้เส้นคั่นปลายมน`, !!m && /border-radius/.test(m[1]));
  });
  ok('ไทล์บน HUD ใช้เส้นคั่นปลายมน',
    /\.hud-item \+ \.hud-item::before\s*\{[^}]*border-radius/.test(cssCode));
}

// ===========================================================================
head('6. ป้ายบนแผนที่ต้องโค้งพอให้เห็นว่าโค้ง');
// ===========================================================================
{
  /*
    ป้ายพวกนี้อยู่ใน divIcon ของ Leaflet ซึ่งไม่ได้อยู่ในต้นไม้ DOM ของแอป
    var(--rad-*) จึงใช้ไม่ได้ ต้องใส่ตัวเลข  แต่ต้องไม่น้อยกว่า 6 px
    เพราะป้ายสูงแค่ราว 14 px รัศมี 3-4 px มองแล้วยังเป็นเหลี่ยม
  */
  const mapFiles = ['components/map/icons.jsx', 'components/map/DrawGuides.jsx'];
  const small = [];
  mapFiles.forEach((r) => {
    const code = fs.readFileSync(path.join(SRC, r), 'utf8');
    for (const m of code.matchAll(/border-radius:\s*(\d+)px/g)) {
      if (Number(m[1]) < 6) small.push(`${r}: ${m[1]}px`);
    }
  });
  ok('ไม่มีป้ายบนแผนที่ที่รัศมีน้อยกว่า 6px', small.length === 0, small.join(' | '));

  // กราฟโปรไฟล์ความสูงปิดรูปด้วยมุมฉาก ต้องถูกตัดด้วยรัศมีที่ตัว svg
  const alt = fs.readFileSync(path.join(SRC, 'components/planner/AltitudeSection.jsx'), 'utf8');
  ok('กราฟความสูงตัดมุมของพื้นที่ระบายสี',
    /<svg[\s\S]{0,320}?borderRadius/.test(alt));
}

// ===========================================================================
head('7. ตะแกรงชั้นสุดท้าย');
// ===========================================================================
{
  // ถ้าวันหลังมีใครใส่ปุ่มใหม่แล้วลืมกำหนดรัศมี ต้องยังโค้งอยู่
  ok('มีค่าปริยายรัศมีให้ทุกอย่างที่กดได้',
    /button,\s*input,\s*select,\s*textarea[^{]*\{[^}]*border-radius/.test(cssCode));

  // แถบเมนูล่างของมือถือต้องเป็นแถบลอย ไม่ใช่แถบชนขอบจอ (ซึ่งโค้งไม่ได้)
  const mobile = cssCode.slice(cssCode.indexOf('@media (max-width: 900px)'));
  const navRule = mobile.match(/\.nav-tabs\s*\{([^}]*)\}/);
  /*
    เช็ค "เว้นขอบจริงไหม" ไม่ใช่ "เขียนด้วยสูตรไหน"

    ค่าพวกนี้กลายเป็น calc(var(--sp-2) + env(safe-area-inset-*)) ตอนเพิ่มการ
    กันรอยบาก/แถบโฮมของ iPhone  เจตนาเดิมคือ "ไม่ชนขอบจอ" ซึ่งยังเป็นจริงอยู่
    เทสต์จึงต้องดูว่าแต่ละด้านอ้างถึงระยะขอบ ไม่ใช่บังคับรูปแบบการเขียน
  */
  const inset = (side) => new RegExp(`${side}:[^;]*--sp-2`).test(navRule ? navRule[1] : '');
  ok('แถบเมนูมือถือเว้นขอบออกจากจอทั้งสามด้าน',
    !!navRule && inset('left') && inset('right') && inset('bottom'),
    navRule ? navRule[1].trim() : '-');
  ok('แถบเมนูมือถือมีมุมโค้ง', !!navRule && /border-radius:\s*var\(--rad-xl\)/.test(navRule[1]));

  // แผ่นเลื่อนต้องโค้งครบสี่มุม ไม่ใช่โค้งแค่สองมุมบน
  const sheet = mobile.match(/\.side-panel\s*\{([^}]*)\}/);
  ok('แผ่นเลื่อนมือถือโค้งครบสี่มุม',
    !!sheet && /border-radius:\s*var\(--rad-xl\);/.test(sheet[1]), sheet ? sheet[1].trim() : '-');

  // หน้าตั้งค่าบนมือถือต้องไม่ล้างรัศมีทิ้ง
  const settings = mobile.match(/\.settings-container\s*\{([^}]*)\}/);
  ok('หน้าตั้งค่าบนมือถือยังเป็นการ์ดมุมโค้ง',
    !!settings && !/border-radius:\s*0/.test(settings[1]) && !/border:\s*0/.test(settings[1]),
    settings ? settings[1].trim() : '-');
}

console.log(`\n${'='.repeat(74)}`);
console.log(`ผลรวม: ผ่าน ${pass} / ล้มเหลว ${fail}`);
console.log('='.repeat(74));
process.exit(fail ? 1 : 0);
