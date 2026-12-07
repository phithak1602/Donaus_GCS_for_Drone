// ตรวจว่าพิกัดจากแผนที่ไปถึง payload ที่ส่งขึ้นโดรนโดยไม่ถูกแก้ระหว่างทาง
//
// จุดที่ต้องระวังที่สุดคือ mapOffset (ฟีเจอร์ Warp ที่ให้ผู้ใช้ลากภาพแผนที่
// ให้ตรงกับพื้นที่จริง) ถ้า offset นั้นหลุดไปปนกับพิกัดที่อัปโหลด
// โดรนจะบินเบี้ยวไปทั้งแปลงเท่ากับระยะที่ลาก โดยบนจอดูเหมือนถูกต้องทุกอย่าง
import { applyOffset, removeOffset } from '../src/lib/geo.js';
import {
  buildMissionItems, itemsToPlan, writeWaypointsFile, readWaypointsFile,
} from '../src/lib/missionFormat.js';
import { MAV_FRAME_GLOBAL, MAV_FRAME_GLOBAL_RELATIVE_ALT, MAV_CMD } from '../src/config.js';
import { estimateMissionTime } from '../src/lib/missionTime.js';

let pass = 0, fail = 0;
const check = (name, cond, detail = '') => {
  if (cond) pass++;
  else { fail++; console.log(`  x FAIL: ${name} ${detail}`); }
};

console.log('='.repeat(74));
console.log('  ความเที่ยงของพิกัด: แผนที่ -> payload ที่ส่งขึ้นโดรน');
console.log('='.repeat(74));

const PTS = [
  [18.8112297, 98.4426412],
  [18.81123456789, 98.44264123456],
  [18.8000001, 98.3872999],
  [-33.8688197, 151.2092955],
  [-45.123456, -170.987654],
  [0, 0],
];

// --- 1. offset ต้องกลับมาที่เดิมเป๊ะ ---
console.log('\n[1] applyOffset แล้ว removeOffset ต้องได้ค่าเดิม');
const off = { dLat: 0.0004, dLng: -0.0007 };
let worstRound = 0;
for (const p of PTS) {
  const back = removeOffset(applyOffset(p, off), off);
  worstRound = Math.max(worstRound, Math.abs(back[0] - p[0]), Math.abs(back[1] - p[1]));
}
console.log(`     คลาดเคลื่อนจากการไป-กลับ ${(worstRound * 111320 * 100).toExponential(2)} ซม.`);
check('ไป-กลับแล้วคลาดเคลื่อนน้อยกว่า 0.1 มม.', worstRound * 111320 < 0.0001,
  `${worstRound}`);

console.log('[2] offset ศูนย์ต้องคืนวัตถุเดิมโดยไม่แตะ');
const zero = { dLat: 0, dLng: 0 };
check('applyOffset ไม่สร้างของใหม่เมื่อ offset = 0', applyOffset(PTS[0], zero) === PTS[0]);
check('removeOffset ไม่สร้างของใหม่เมื่อ offset = 0', removeOffset(PTS[0], zero) === PTS[0]);

// --- 3. payload ที่อัปโหลดต้องเป็นพิกัดจริง ไม่ใช่พิกัดที่เลื่อนแล้ว ---
console.log('[3] payload ที่อัปโหลดต้องไม่มี offset ปน');
// ปิดคำสั่งบินขึ้นและคำสั่งปิดท้าย เพื่อให้ดัชนีของรายการตรงกับจุดพอดี
// (โครงสร้างเต็มของภารกิจโดรนตรวจแยกในตอนที่ 8)
const PLAIN = { autoTakeoff: false, endAction: 'hold', altitudes: 30 };
const items = buildMissionItems(PTS, { home: PTS[0], homeAlt: 0, ...PLAIN });
let clean = true;
PTS.forEach((p, i) => {
  const it = items[i + 1];
  if (it.lat !== p[0] || it.lng !== p[1]) {
    clean = false;
    console.log(`     จุด ${i}: payload (${it.lat}, ${it.lng}) != แผนที่ (${p[0]}, ${p[1]})`);
  }
});
check('พิกัดใน payload ตรงกับที่เก็บไว้ทุกบิต', clean);

const shifted = applyOffset(PTS, off);
const itemsShifted = buildMissionItems(shifted, { home: shifted[0], homeAlt: 0, ...PLAIN });
check('ถ้าเผลอส่งพิกัดที่เลื่อนแล้ว ค่าจะต่างจริง (เทสต์นี้ตรวจได้จริง)',
  itemsShifted[1].lat !== items[1].lat);
const shiftM = Math.abs(itemsShifted[1].lat - items[1].lat) * 111320;
console.log(`     ถ้า offset หลุดไปปน โดรนจะเบี้ยว ${shiftM.toFixed(1)} เมตร`);

// --- 4. โครงสร้างรายการ ---
console.log('[4] โครงสร้างรายการตรงตาม Mission Planner');
check('seq 0 เป็น HOME frame GLOBAL', items[0].frame === MAV_FRAME_GLOBAL);
check('seq 0 ตั้ง current = 1', items[0].current === 1);
check('จุดอื่นใช้ frame GLOBAL_RELATIVE_ALT',
  items.slice(1).every((i) => i.frame === MAV_FRAME_GLOBAL_RELATIVE_ALT));
check('ทุกจุดเป็น NAV_WAYPOINT',
  items.every((i) => i.command === MAV_CMD.NAV_WAYPOINT));
check('seq เรียงต่อเนื่อง',
  items.every((it, i) => it.seq === i), items.map((i) => i.seq).join(','));
check('จำนวนรายการ = จุด + HOME', items.length === PTS.length + 1);

// --- 5. degE7 ที่ backend จะแปลง ---
console.log('[5] ค่าที่ backend จะแปลงเป็น degE7');
let worstE7 = 0;
for (const p of PTS) {
  const latE7 = Math.round(p[0] * 1e7);
  const lngE7 = Math.round(p[1] * 1e7);
  check(`degE7 ของ ${p[0]} อยู่ในช่วง int32`, latE7 >= -2147483648 && latE7 <= 2147483647);
  check(`degE7 ของ ${p[1]} อยู่ในช่วง int32`, lngE7 >= -2147483648 && lngE7 <= 2147483647);
  const err = Math.hypot(
    (latE7 / 1e7 - p[0]) * 111320,
    (lngE7 / 1e7 - p[1]) * 111320 * Math.cos((p[0] * Math.PI) / 180),
  );
  worstE7 = Math.max(worstE7, err);
}
console.log(`     คลาดเคลื่อนสูงสุดจากการปัดเป็น degE7: ${(worstE7 * 100).toFixed(3)} ซม.`);
check('คลาดเคลื่อนต่ำกว่า 1 ซม.', worstE7 < 0.01, `${(worstE7 * 100).toFixed(3)} ซม.`);

// --- 6. ไฟล์ .waypoints ไป-กลับ ---
console.log('[6] เขียนไฟล์ .waypoints แล้วอ่านกลับ');
// รูปแบบ QGC WPL 110 เขียนทศนิยม 8 ตำแหน่ง — ตรงกับที่ Mission Planner เขียนจริง
// (ตรวจแล้วกับ ex_wayoint_v2.waypoints ที่ MP สร้าง: 18.81122970)
// 1e-8 องศา = 1.1 มม. ซึ่งละเอียดกว่า degE7 (1.1 ซม.) ที่ส่งขึ้นรถจริงอยู่แล้ว
// การไป-กลับจึงต้องเพี้ยนน้อยกว่าความละเอียดของ degE7 เท่านั้น ไม่ใช่ศูนย์
const DEG_E7 = 1e-7;
const text = writeWaypointsFile(items);
const back = readWaypointsFile(text);
let fileOk = true;
let worstFile = 0;
items.forEach((it, i) => {
  const b = back[i];
  if (!b) { fileOk = false; return; }
  const d = Math.max(Math.abs(b.lat - it.lat), Math.abs(b.lng - it.lng));
  worstFile = Math.max(worstFile, d);
  if (d > DEG_E7 / 2) {
    fileOk = false;
    console.log(`     รายการ ${i}: (${b.lat}, ${b.lng}) != (${it.lat}, ${it.lng})`);
  }
});
console.log(`     เพี้ยนสูงสุด ${(worstFile * 111320 * 1000).toFixed(3)} มม. ` +
  `(ความละเอียด degE7 = ${(DEG_E7 * 111320 * 1000).toFixed(1)} มม.)`);
check('ไฟล์ไป-กลับเพี้ยนน้อยกว่าความละเอียดที่ส่งขึ้นรถ', fileOk);
check('ทศนิยม 8 ตำแหน่งเท่ากับที่ Mission Planner เขียน',
  /	18\.\d{8}	/.test(text) || /	-?\d+\.\d{8}	/.test(text));
check('จำนวนรายการเท่าเดิม', back.length === items.length, `${back.length} vs ${items.length}`);

// --- 7. กรณีผิดปกติ ---
console.log('[7] จุดผิดปกติ');
check('รายการว่างไม่ throw', (() => {
  try { buildMissionItems([], {}); return true; } catch { return false; }
})());
check('จุดเดียวได้ 2 รายการ (HOME + จุด)',
  buildMissionItems([[18.81, 98.4373]], PLAIN).length === 2);

const many = Array.from({ length: 2000 }, (_, i) => [18.8 + i * 1e-5, 98.3873 + i * 1e-5]);
const bigItems = buildMissionItems(many, PLAIN);
check('2000 จุดสร้างครบ', bigItems.length === 2001, `${bigItems.length}`);
check('จุดสุดท้ายพิกัดถูก',
  bigItems[2000].lat === many[1999][0] && bigItems[2000].lng === many[1999][1]);

// --- 8. โครงสร้างเต็มของภารกิจโดรน ---
//
// ส่วนนี้ไม่มีในระบบรถ เพราะภารกิจรถมีแต่ HOME กับ waypoint
// ของโดรนต้องมี NAV_TAKEOFF เป็นรายการแรก ไม่งั้น ArduCopter จะไม่ยอม
// ออกตัวจากพื้นในโหมด AUTO เลย และต้องมีคำสั่งปิดท้ายว่าจะกลับฐานหรือลงจอด
console.log('[8] โครงสร้างเต็มของภารกิจโดรน (บินขึ้น -> จุดบิน -> กลับฐาน)');
// ใช้ชุดพิกัดของตัวเอง ไม่ใช่ PTS ที่ด้านบน เพราะ PTS มีจุด (0,0) ปนอยู่
// เป็นกรณีทดสอบขอบ  ส่วนตัวแกะภารกิจกลับถือว่า NAV_WAYPOINT ที่ (0,0)
// คือรายการเปล่าที่โปรแกรมอื่นใส่มาเป็นตัวคั่น จึงข้ามทิ้งตามเจตนา
const FPTS = [
  [18.8112297, 98.4426412],
  [18.8120000, 98.4433000],
  [18.8130000, 98.4443000],
];
const ALTS = FPTS.map((_, i) => 20 + i * 5);
const full = buildMissionItems(FPTS, {
  home: FPTS[0], homeAlt: 0, altitudes: ALTS,
  autoTakeoff: true, takeoffAlt: 12, endAction: 'rtl',
  missionSpeed: 4, camTriggerDist: 15,
});

check('seq 0 ยังเป็น HOME', full[0].frame === MAV_FRAME_GLOBAL && full[0].current === 1);
check('รายการถัดจาก HOME คือ NAV_TAKEOFF', full[1].command === MAV_CMD.NAV_TAKEOFF);
check('NAV_TAKEOFF ใช้ความสูงที่สั่ง', full[1].alt === 12);
check('NAV_TAKEOFF ไม่ผูกพิกัด (ไต่ขึ้นตรงจุดที่ยืนอยู่)', full[1].lat === 0 && full[1].lng === 0);
check('มีคำสั่งตั้งความเร็วภารกิจ',
  full.some((i) => i.command === MAV_CMD.DO_CHANGE_SPEED && i.p2 === 4));
check('มีคำสั่งเปิดกล้องตามระยะ',
  full.some((i) => i.command === MAV_CMD.DO_SET_CAM_TRIGG_DIST && i.p1 === 15));
check('ปิดกล้องก่อนจบภารกิจ',
  full.filter((i) => i.command === MAV_CMD.DO_SET_CAM_TRIGG_DIST && i.p1 === 0).length === 1);
check('รายการสุดท้ายเป็น RTL', full[full.length - 1].command === MAV_CMD.NAV_RETURN_TO_LAUNCH);
check('seq ยังเรียงต่อเนื่องหลังแทรกคำสั่งเสริม',
  full.every((it, i) => it.seq === i), full.map((i) => i.seq).join(','));

const navPts = full.filter((i, i2) => i2 > 0 && i.command === MAV_CMD.NAV_WAYPOINT);
check('จำนวน NAV_WAYPOINT เท่าจำนวนจุดที่วางไว้', navPts.length === FPTS.length);
check('ความสูงรายจุดไปถึงรายการครบทุกจุด',
  navPts.every((it, i) => it.alt === ALTS[i]), navPts.map((i) => i.alt).join(','));

// ลงจอดที่จุดสุดท้ายต้องระบุพิกัดไว้ชัดเจน ไม่ใช่ 0,0
// (LAND ที่พิกัด 0,0 แปลว่า "ลงตรงที่อยู่ตอนนี้" ซึ่งขึ้นกับว่าโดรนดริฟต์ไปไหนแล้ว)
const landing = buildMissionItems(FPTS, { home: FPTS[0], altitudes: 25, endAction: 'land' });
const landItem = landing[landing.length - 1];
check('จบด้วย LAND ที่พิกัดจุดสุดท้าย',
  landItem.command === MAV_CMD.NAV_LAND
  && landItem.lat === FPTS[FPTS.length - 1][0]
  && landItem.lng === FPTS[FPTS.length - 1][1]);

// แกะภารกิจกลับมาต้องได้ความสูงเดิมครบ ไม่งั้นเปิดไฟล์เก่ามาแล้วอัปโหลดใหม่
// โดรนจะบินคนละความสูงกับที่วางแผนไว้
const plan = itemsToPlan(full);
check('แกะกลับได้พิกัดครบ', plan.points.length === FPTS.length);
check('แกะกลับได้ความสูงเดิมทุกจุด',
  plan.altitudes.every((a, i) => a === ALTS[i]), plan.altitudes.join(','));
check('แกะกลับได้ความสูงตอนบินขึ้น', plan.takeoffAlt === 12);
check('แกะกลับได้คำสั่งปิดท้าย', plan.endAction === 'rtl');

// --- 9. เส้นทางกลับฐานที่วาดเอง + ลงจอดที่สถานี ---
//
// โหมดนี้มีเพื่อแทน RTL ซึ่งบิน "เส้นตรง" กลับ HOME ที่ RTL_ALT โดยไม่รู้จัก
// สิ่งกีดขวาง และลงที่จุดติดอาวุธ ไม่ใช่แท่นจอด
//
// สิ่งที่ต้องตรวจคือลำดับคำสั่งท้ายภารกิจต้องออกมาเป็น
//   waypoint ตามเส้นที่วาด -> ลอยรอเหนือสถานี -> LAND ที่พิกัดสถานี
// ถ้าลำดับนี้เพี้ยน โดรนจะลงผิดที่หรือลงกลางอากาศ
console.log('\n[9] เส้นทางกลับฐานที่วาดเอง + ลงจอดที่สถานี');
const RET = [
  [18.8135000, 98.4428000],
  [18.8128000, 98.4421000],
];
const STATION = [18.8112297, 98.4426412];
const withPath = buildMissionItems(FPTS, {
  home: FPTS[0], homeAlt: 0, altitudes: 30,
  autoTakeoff: true, takeoffAlt: 10, endAction: 'path',
  returnPath: RET, returnAlt: 45,
  station: STATION, stationHoverAlt: 12, stationHoverSec: 5,
});

const tailCmds = withPath.slice(-4).map((i) => i.command);
check('ท้ายภารกิจเรียงเป็น WP · WP · LOITER_TIME · LAND',
  tailCmds.join(',') === [
    MAV_CMD.NAV_WAYPOINT, MAV_CMD.NAV_WAYPOINT,
    MAV_CMD.NAV_LOITER_TIME, MAV_CMD.NAV_LAND,
  ].join(','), tailCmds.join(','));

const retItems = withPath.slice(-4, -2);
check('จุดขากลับตรงกับที่วาดไว้',
  retItems.every((it, i) => it.lat === RET[i][0] && it.lng === RET[i][1]));
check('จุดขากลับใช้ความสูงขากลับ ไม่ใช่ความสูงภารกิจ',
  retItems.every((it) => it.alt === 45), retItems.map((i) => i.alt).join(','));

const loiter = withPath[withPath.length - 2];
check('ลอยรอเหนือพิกัดสถานี',
  loiter.lat === STATION[0] && loiter.lng === STATION[1]);
check('ลอยรอที่ความสูงที่ตั้งไว้', loiter.alt === 12, String(loiter.alt));
check('วินาทีที่ลอยรออยู่ใน p1', loiter.p1 === 5, String(loiter.p1));

const landOnStation = withPath[withPath.length - 1];
check('LAND ที่พิกัดสถานี ไม่ใช่ 0,0',
  landOnStation.lat === STATION[0] && landOnStation.lng === STATION[1]);
check('ไม่มี RTL ปนมาในโหมดนี้',
  !withPath.some((i) => i.command === MAV_CMD.NAV_RETURN_TO_LAUNCH));

// ลอยรอ 0 วินาที = เข้าจุดแล้วลงเลย ต้องเป็น waypoint ธรรมดาไม่ใช่ LOITER_TIME
// (LOITER_TIME ที่ p1 = 0 ArduCopter จะถือว่าเป็นจุดผ่านเฉย ๆ ซึ่งกำกวม)
const noHover = buildMissionItems(FPTS, {
  home: FPTS[0], altitudes: 30, endAction: 'path',
  returnPath: RET, returnAlt: 45,
  station: STATION, stationHoverAlt: 12, stationHoverSec: 0,
});
check('ลอยรอ 0 วิ ใช้ NAV_WAYPOINT ไม่ใช่ LOITER_TIME',
  noHover[noHover.length - 2].command === MAV_CMD.NAV_WAYPOINT
  && !noHover.some((i) => i.command === MAV_CMD.NAV_LOITER_TIME));

/*
  ไม่ได้ปักจุดสถานี = ต้องถอยไปใช้ RTL

  ถ้าปล่อยให้ภารกิจจบลงเฉย ๆ หลังจุดสุดท้ายของเส้นทางกลับ ArduCopter จะค้าง
  ลอยอยู่ตรงนั้นจนแบตหมดแล้วร่วง — แย่กว่าการลงผิดที่
*/
const noStation = buildMissionItems(FPTS, {
  home: FPTS[0], altitudes: 30, endAction: 'path',
  returnPath: RET, returnAlt: 45, station: null,
});
check('ไม่มีจุดสถานี -> ปิดท้ายด้วย RTL',
  noStation[noStation.length - 1].command === MAV_CMD.NAV_RETURN_TO_LAUNCH);
check('ไม่มีจุดสถานี -> ไม่มี LAND ลอย ๆ',
  !noStation.some((i) => i.command === MAV_CMD.NAV_LAND));

// ไม่ได้วาดเส้นทางกลับ แต่ปักสถานีไว้ = บินตรงจากจุดสุดท้ายเข้าสถานีแล้วลง
const noRet = buildMissionItems(FPTS, {
  home: FPTS[0], altitudes: 30, endAction: 'path',
  returnPath: [], station: STATION, stationHoverAlt: 12, stationHoverSec: 5,
});
check('ไม่มีเส้นทางกลับ แต่ยังลงที่สถานีได้',
  noRet[noRet.length - 1].command === MAV_CMD.NAV_LAND
  && noRet[noRet.length - 1].lat === STATION[0]);

check('seq เรียงต่อเนื่องในโหมดกลับตามเส้นทาง',
  withPath.every((it, i) => it.seq === i), withPath.map((i) => i.seq).join(','));

// แกะกลับต้องรู้ว่าเป็นโหมดกลับตามเส้นทาง และได้พิกัดสถานีคืนมา
const planPath = itemsToPlan(withPath);
check('แกะกลับได้โหมด path', planPath.endAction === 'path', planPath.endAction);
check('แกะกลับได้พิกัดจุดลงจอด',
  planPath.landAt?.[0] === STATION[0] && planPath.landAt?.[1] === STATION[1]);

// --- 10. เวลาบินต้องนับขากลับที่วาดเองด้วย ---
//
// ถ้าไม่นับ หน้าตรวจก่อนบินจะสรุปว่าแบตพอทั้งที่ไม่พอ ซึ่งผิดในทิศทางที่
// อันตรายที่สุด — เส้นทางที่ลากอ้อมสิ่งกีดขวางยาวกว่า RTL เส้นตรงเสมอ
console.log('\n[10] เวลาบินนับขากลับที่วาดเอง');
const FAR = [
  [18.8135000, 98.4573000],
  [18.8128000, 98.4673000],
];
const tRtl = estimateMissionTime(FPTS, {}, { altitudes: 30, takeoffAlt: 10, endAction: 'rtl' });
const tPath = estimateMissionTime(FPTS, {}, {
  altitudes: 30, takeoffAlt: 10, endAction: 'path',
  returnPath: FAR, returnAlt: 45, station: STATION,
  stationHoverAlt: 12, stationHoverSec: 30,
});
console.log(`     RTL ${tRtl.seconds.toFixed(0)} วิ · กลับตามเส้นทางที่อ้อมไกล ${tPath.seconds.toFixed(0)} วิ`);
check('ขากลับที่อ้อมไกลกินเวลามากกว่า RTL เส้นตรง', tPath.seconds > tRtl.seconds,
  `${tPath.seconds.toFixed(0)} vs ${tRtl.seconds.toFixed(0)}`);
check('ระยะทางรวมนับขากลับเข้าไปด้วย', tPath.distance > tRtl.distance,
  `${tPath.distance.toFixed(0)} vs ${tRtl.distance.toFixed(0)}`);
check('เวลาที่ลอยรอเหนือสถานีถูกนับ', tPath.returnSeconds >= 30,
  tPath.returnSeconds.toFixed(1));

console.log('='.repeat(74));
console.log(`ผลรวม: ผ่าน ${pass} / ล้มเหลว ${fail}`);
console.log('='.repeat(74));
process.exit(fail ? 1 : 0);
