// ==========================================
// เครื่องมือแผนที่: รหัสในแถบเครื่องมือต้องตรงกับที่ตัววาดรอไว้
// ==========================================
//
// บั๊กที่เคยเกิด
// ------------
// แถบเครื่องมือตั้งรหัสรูปแบบการวาดเป็น 'free' เพราะอ่านแล้วเข้าใจง่ายกว่า
// แต่ตัววาด (useShapeDrawing) เช็ค `polygonType === 'polygon'` ตอนปิดรูป
//
// ผลคือพอผู้ใช้กดเลือก "วาดอิสระ" ค่าจะกลายเป็น 'free' แล้ว
//   · คลิกบนแผนที่ยังเก็บจุดได้ปกติ (เห็นเส้นร่าง)
//   · แต่กด "ยืนยัน / จบการวาด" แล้วไม่มีอะไรเกิดขึ้นเลย
//   · ไม่มี error ไม่มีคำเตือน — เงียบสนิท
// กลายเป็นอาการ "ใช้เครื่องมือพื้นที่แล้ววาดไม่ได้"
//
// ชุดนี้จับคู่รหัสระหว่างสองไฟล์โดยตรง ไม่ต้องเปิดเบราว์เซอร์

import fs from 'node:fs';
import path from 'node:path';

let pass = 0;
let fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass += 1; console.log(`  ผ่าน  ${name}`); }
  else { fail += 1; console.log(`  ล้มเหลว  ${name} ${detail}`); }
};
const head = (s) => console.log(`\n--- ${s} ---`);

const read = (p) => fs.readFileSync(path.join('src', p), 'utf8');
const toolbar = read('components/map/MapToolbar.jsx');
const css = read('index.css').replace(/\/\*[\s\S]*?\*\//g, '');
const drawing = read('hooks/useShapeDrawing.js');
const controls = read('components/map/MapControls.jsx');
const planner = read('pages/PlannerPage.jsx');

console.log('==========================================================');
console.log('  เครื่องมือแผนที่');
console.log('==========================================================');

// ===========================================================================
head('1. รหัสรูปแบบการวาดต้องตรงกันสองฝั่ง');
// ===========================================================================
{
  const shapeIds = [...toolbar.matchAll(/\{\s*id:\s*'([a-z]+)',\s*label:\s*'(?:วาดอิสระ|สี่เหลี่ยม|วงกลม)'/g)]
    .map((m) => m[1]);
  console.log(`     รหัสในแถบเครื่องมือ: ${shapeIds.join(' · ')}`);
  ok('แถบเครื่องมือมีรูปแบบครบสามแบบ', shapeIds.length === 3, shapeIds.join(','));

  // ค่าที่ตัววาดยอมรับจริง
  const accepted = new Set();
  if (/polygonType === 'polygon'/.test(drawing)) accepted.add('polygon');
  [...drawing.matchAll(/activeType === '([a-z]+)'/g)].forEach((m) => accepted.add(m[1]));
  console.log(`     รหัสที่ตัววาดรู้จัก : ${[...accepted].join(' · ')}`);

  shapeIds.forEach((id) => {
    ok(`รูปแบบ "${id}" ตัววาดรู้จัก`, accepted.has(id),
      `ตัววาดรู้จักแค่ ${[...accepted].join(', ')}`);
  });

  ok('ไม่มีรหัส "free" หลงเหลือ (เคยทำให้ปิดรูปไม่ได้)',
    !/id:\s*'free'/.test(toolbar));
  ok('ค่าเริ่มต้นของ polygonType ตรงกับรหัสในแถบเครื่องมือ',
    shapeIds.includes((drawing.match(/useState\('([a-z]+)'\);\s*\/\/?/) || [])[1]
      || (drawing.match(/const \[polygonType, setPolygonType\] = useState\('([a-z]+)'\)/) || [])[1]),
    (drawing.match(/const \[polygonType, setPolygonType\] = useState\('([a-z]+)'\)/) || [])[1]);
  ok('ค่าเริ่มต้นของ obstacleType ตรงกับรหัสในแถบเครื่องมือ',
    shapeIds.includes((drawing.match(/const \[obstacleType, setObstacleType\] = useState\('([a-z]+)'\)/) || [])[1]),
    (drawing.match(/const \[obstacleType, setObstacleType\] = useState\('([a-z]+)'\)/) || [])[1]);
}

// ===========================================================================
head('2. รหัสเครื่องมือต้องตรงกับที่หน้าวางแผนใช้');
// ===========================================================================
{
  const toolIds = [...toolbar.matchAll(/\{\s*id:\s*'([a-z]+)',\s*label:\s*'[^']+',\s*icon:\s*\w+,\s*lock:/g)]
    .map((m) => m[1]);
  console.log(`     รหัสเครื่องมือ: ${toolIds.join(' · ')}`);
  // แปด: เลื่อน · แก้ไข · เส้นตรง · พื้นที่ · เขตห้ามบิน · ทางกลับฐาน ·
  //       จุดลงจอด · ปรับแผนที่
  ok('มีเครื่องมือครบแปดอย่าง', toolIds.length === 8, toolIds.join(','));
  ['pan', 'edit', 'line', 'polygon', 'obstacle', 'return', 'station', 'warp'].forEach((id) => {
    ok(`มีเครื่องมือ '${id}'`, toolIds.includes(id), toolIds.join(','));
  });

  // รหัสที่โค้ดส่วนอื่นเทียบจริง
  const used = new Set(
    [...(`${planner}${drawing}${controls}`).matchAll(/toolMode (?:===|!==) '([a-z]+)'/g)].map((m) => m[1])
  );
  console.log(`     รหัสที่โค้ดอื่นเทียบ: ${[...used].join(' · ')}`);
  used.forEach((id) => {
    ok(`โค้ดเทียบ '${id}' -> มีในแถบเครื่องมือจริง`, toolIds.includes(id));
  });
  ok("ค่าเริ่มต้นของ toolMode คือ 'pan'",
    /const \[toolMode, setToolMode\] = useState\('pan'\)/.test(drawing));
}

// ===========================================================================
head('3. ล็อกแผนที่เฉพาะตอนวาดเท่านั้น');
// ===========================================================================
{
  /**
   * เดิมล็อกทุกโหมดที่ไม่ใช่ 'pan' ทำให้โหมดแก้ไขกับปรับแผนที่
   * เลื่อน/ซูมไม่ได้เลย ทั้งที่สองโหมดนั้นต้องเลื่อนไปดูจุดอื่นตลอด
   */
  ok('ไม่ได้ล็อกทุกโหมดที่ไม่ใช่ pan อีกแล้ว',
    !/toolMode !== 'pan'\)\s*;/.test(controls.replace(/\s+/g, ' ')) || /DRAW_TOOLS/.test(controls));
  ok('ระบุชัดเจนว่าเครื่องมือไหนต้องล็อก', /DRAW_TOOLS/.test(controls));
  const drawTools = (controls.match(/const DRAW_TOOLS = \[([^\]]+)\]/) || [])[1] || '';
  ['line', 'polygon', 'obstacle', 'return', 'station'].forEach((id) => {
    ok(`เครื่องมือ '${id}' ต้องล็อกแผนที่`, drawTools.includes(`'${id}'`), drawTools);
  });
  ['edit', 'warp', 'pan'].forEach((id) => {
    ok(`เครื่องมือ '${id}' ต้องเลื่อนแผนที่ได้`, !drawTools.includes(`'${id}'`), drawTools);
  });
  // แถบเครื่องมือส่ง lock มาให้ตรงกับที่ MapControls คิดเอง
  const locked = [...toolbar.matchAll(/id: '([a-z]+)',[^}]*lock: (true|false)/g)]
    .filter((m) => m[2] === 'true').map((m) => m[1]);
  // เทียบกับ DRAW_TOOLS ตรง ๆ ไม่ฮาร์ดโค้ดรายชื่อ เพราะข้อที่ต้องจริงคือ
  // "สองที่ต้องตรงกัน" ไม่ใช่ "ต้องมีเครื่องมือเท่านี้" — พอเพิ่มเครื่องมือใหม่
  // รายชื่อฮาร์ดโค้ดจะพังทั้งที่ระบบถูกต้อง แล้วก็ถูกแก้ให้ผ่านแบบไม่ได้ตรวจอะไร
  const drawToolIds = [...drawTools.matchAll(/'([a-z]+)'/g)].map((m) => m[1]).sort();
  ok('lock=true ในแถบเครื่องมือ ตรงกับ DRAW_TOOLS ของ MapControls',
    locked.sort().join(',') === drawToolIds.join(','),
    `toolbar=${locked.join(',')} | controls=${drawToolIds.join(',')}`);
}

// ===========================================================================
head('4. หน้าวางแผนต่อสายให้แถบเครื่องมือครบทุกเส้น');
// ===========================================================================
{
  const required = [
    'toolMode', 'setToolMode', 'polygonType', 'setPolygonType',
    'obstacleType', 'setObstacleType', 'setIsMapLocked',
    'selectedShape', 'setSelectedShape', 'onDeleteShape', 'onResetOffset',
  ];
  const block = planner.slice(planner.indexOf('<MapToolbar'), planner.indexOf('/>', planner.indexOf('<MapToolbar')));
  required.forEach((prop) => {
    ok(`ส่ง ${prop} ให้แถบเครื่องมือ`, block.includes(`${prop}=`));
  });
  // และแถบเครื่องมือรับครบทุกตัวที่ตัวเองใช้
  const declared = (toolbar.match(/export function MapToolbar\(\{([\s\S]*?)\}\)/) || [])[1] || '';
  required.forEach((prop) => {
    ok(`แถบเครื่องมือรับ ${prop}`, declared.includes(prop));
  });
}

console.log('\n==========================================================');

// ===========================================================================
head('5. แถบเครื่องมือต้องอยู่บรรทัดเดียวและไม่ถูกตัดท้าย');
// ===========================================================================
{
  const bar = (css.match(/\.maptool-bar\s*\{([^}]*)\}/) || [])[1] || '';
  const box = (css.match(/\.maptool\s*\{([^}]*)\}/) || [])[1] || '';

  ok('ห้ามตัดลงบรรทัดใหม่', /flex-wrap:\s*nowrap/.test(bar), bar.trim());
  ok('ล้นแล้วเลื่อนข้างได้ ไม่ใช่ถูกตัดหาย', /overflow-x:\s*auto/.test(bar));
  ok('ปุ่มไม่ถูกบีบจนอ่านไม่ออก',
    /\.maptool-btn,\s*\.maptool-toggle\s*\{[^}]*flex-shrink:\s*0/.test(css));

  /*
    ห้ามตั้งเพดานความกว้างเป็นตัวเลข px ตายตัว

    ความกว้างจริงของแถบขึ้นกับฟอนต์ที่โหลดได้ ภาษาที่แสดง และขนาดตัวอักษร
    ของระบบ — ประมาณเป็นตัวเลขแล้วพลาดทุกที  เคยตั้ง 780 px จากการเดา
    ความกว้างตัวอักษรไทย แล้วปุ่มสุดท้ายโดนตัดท้ายหายไปครึ่งคำ
  */
  ok('ไม่มีเพดานความกว้างเป็น px ตายตัว',
    !/max-width:\s*min\(\s*\d+px/.test(bar) && !/max-width:\s*\d+px/.test(bar),
    bar.trim());
  ok('ใช้ความกว้างเท่าที่แผนที่มีให้', /max-width:\s*100%/.test(bar));

  /*
    กล่องแม่ต้องมีความกว้างที่แน่นอน

    ถ้ากำหนดแค่ left กล่อง absolute จะหดตามเนื้อใน แล้ว max-width: 100%
    ของลูกก็ไปอ้างอิงกับความกว้างที่ลูกเป็นคนกำหนดเอง — วนกันเอง
  */
  ok('กล่องแม่กำหนดทั้ง left และ right', /left:/.test(box) && /right:/.test(box), box.trim());
}

console.log(`ผลรวม: ผ่าน ${pass} / ล้มเหลว ${fail}`);

console.log('==========================================================');
process.exit(fail ? 1 : 0);
