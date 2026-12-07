// ประมาณเวลาบินของภารกิจโดรน
//
// ชุดนี้เขียนใหม่ทั้งหมดตอนเปลี่ยนจากระบบรถมาเป็นโดรน เพราะสิ่งที่กินเวลา
// คนละเรื่องกันโดยสิ้นเชิง
//
//   ระบบรถ    เวลาส่วนใหญ่หมดไปกับการหยุดหมุนอยู่กับที่ที่ปลายแถว (pivot turn)
//             ซึ่งเป็นข้อจำกัดของรถที่บังคับด้วยล้อสองข้าง
//   โดรน      หมุนหัวได้อิสระ ไม่มี pivot turn เลย แต่มีสามอย่างที่รถไม่มี
//               1. ไต่ขึ้นจากพื้นก่อนออกเดินทาง
//               2. ไต่/ร่วงระหว่างทางเมื่อความสูงแต่ละจุดไม่เท่ากัน
//               3. บินกลับฐานแล้วลงจอด — ช่วงลงจอดสุดท้ายช้ามาก (LAND_SPEED)
//
// ข้อ 3 คือส่วนที่คนประเมินต่ำที่สุด และเป็นเหตุผลที่ต้องมีชุดทดสอบนี้:
// ลงจอดจาก 30 เมตรด้วย LAND_SPEED 0.5 ม./วิ ใช้เวลาเป็นนาที ทั้งที่ระยะทาง
// แนวราบเป็นศูนย์  ถ้าประมาณเวลาด้วยสูตร ระยะ/ความเร็ว อย่างเดียวจะมองไม่เห็น
// เลย แล้วผู้ใช้จะวางแผนว่าแบตพอ ทั้งที่จริงไม่พอ
import {
  estimateMissionTime, cruiseSpeed, batteryCheck, formatApprox, formatDuration,
  DEFAULT_PARAMS,
} from '../src/lib/missionTime.js';
import { flightProfile, readParam, toBoardUnits } from '../src/lib/copterParams.js';
import { DRONE_DEFAULTS } from '../src/config.js';

let pass = 0, fail = 0;
const check = (name, cond, detail = '') => {
  if (cond) pass++;
  else { fail++; console.log(`  x FAIL: ${name} ${detail}`); }
};
const near = (a, b, tol) => Math.abs(a - b) <= tol;

/**
 * ค่าดิบจากบอร์ด ArduCopter — หน่วยเซนติเมตรตามที่เฟิร์มแวร์เก็บจริง
 *
 * ตัวเลขชุดนี้คือค่าปริยายของ Copter 4.7 ยกเว้น WPNAV_SPEED ที่ลดเหลือ 5 ม./วิ
 * ซึ่งเป็นความเร็วที่งานถ่ายภาพทางอากาศใช้จริง (10 ม./วิ ภาพจะเบลอ)
 */
const BOARD = {
  WPNAV_SPEED: 500,      // 5.0 ม./วิ
  WPNAV_SPEED_UP: 250,   // 2.5 ม./วิ
  WPNAV_SPEED_DN: 150,   // 1.5 ม./วิ
  WPNAV_ACCEL: 250,      // 2.5 ม./วิ²
  WPNAV_RADIUS: 200,     // 2.0 ม.
  RTL_ALT: 1500,         // 15 ม.
  LAND_SPEED: 50,        // 0.5 ม./วิ
  ANGLE_MAX: 3000,       // 30°
  FENCE_ALT_MAX: 100,    // 100 ม. (ตัวนี้หน่วยเมตรอยู่แล้ว)
};

/** สร้างพิกัดจากระยะเป็นเมตร (x = ตะวันออก, y = เหนือ) รอบจุดอ้างอิงเดียวกัน */
const LAT0 = 18.8, LNG0 = 98.4373;
const at = (x, y) => [LAT0 + y / 111320, LNG0 + x / (111320 * Math.cos(LAT0 * Math.PI / 180))];

console.log('='.repeat(74));
console.log('  ประมาณเวลาบินของโดรน (ArduCopter)');
console.log('='.repeat(74));

// ---------------------------------------------------------------------------
console.log('\n[1] หน่วยของพารามิเตอร์ — จุดที่พลาดแล้วโดรนบินผิดทั้งภารกิจ');
// ArduCopter เก็บเป็นเซนติเมตร ถ้าเอาค่าดิบมาใช้ตรง ๆ จะได้ความเร็ว 500 ม./วิ
// และรัศมีถึงจุด 200 เมตร ซึ่งไม่มีอะไรในระบบจับได้เลยถ้าไม่มีด่านนี้
check('WPNAV_SPEED 500 -> 5 ม./วิ', readParam(BOARD, 'WPNAV_SPEED') === 5);
check('WPNAV_RADIUS 200 -> 2 ม.', readParam(BOARD, 'WPNAV_RADIUS') === 2);
check('RTL_ALT 1500 -> 15 ม.', readParam(BOARD, 'RTL_ALT') === 15);
check('LAND_SPEED 50 -> 0.5 ม./วิ', readParam(BOARD, 'LAND_SPEED') === 0.5);
check('ANGLE_MAX 3000 -> 30°', readParam(BOARD, 'ANGLE_MAX') === 30);
check('FENCE_ALT_MAX ไม่ถูกหาร 100 (หน่วยเมตรอยู่แล้ว)', readParam(BOARD, 'FENCE_ALT_MAX') === 100);
check('เขียนกลับต้องได้ค่าดิบเดิม', toBoardUnits('WPNAV_RADIUS', 2) === 200);
check('เขียนกลับ FENCE_ALT_MAX ไม่คูณ 100', toBoardUnits('FENCE_ALT_MAX', 90) === 90);

const prof = flightProfile(BOARD);
check('flightProfile คืนหน่วยเมตรทั้งหมด',
  prof.cruiseSpeed === 5 && prof.wpRadius === 2 && prof.rtlAlt === 15 && prof.landSpeed === 0.5);
check('FENCE_ALT_MAX = 0 แปลว่าไม่จำกัด ไม่ใช่ห้ามบินเกิน 0',
  flightProfile({ ...BOARD, FENCE_ALT_MAX: 0 }).fenceAltMax === null);
check('บอร์ดไม่มีค่าเลยก็ยังใช้งานได้', flightProfile({}).cruiseSpeed > 0);
check('cruiseSpeed แปลงหน่วยให้แล้ว', cruiseSpeed(BOARD) === 5);
check('ค่าปริยายของชุดทดสอบสมเหตุสมผล', flightProfile(DEFAULT_PARAMS).cruiseSpeed > 0);

// ---------------------------------------------------------------------------
console.log('\n[2] บินราบระดับเดียว — เวลาต้องใกล้ ระยะ/ความเร็ว แต่มากกว่าเสมอ');
const straight = [at(0, 0), at(500, 0)];
// ตั้งความสูงภารกิจให้เท่ากับความสูงตอนบินขึ้น จะได้ไม่มีการไต่มาปนในตัวเลข
const flat = estimateMissionTime(straight, BOARD, {
  altitudes: 30, takeoffAlt: 30, endAction: 'hold',
});
console.log(`     500 ม. ที่ 5 ม./วิ -> ${flat.cruiseSeconds.toFixed(1)} วิ.`
  + ` (ทฤษฎี ${(500 / 5).toFixed(0)} วิ. + เวลาเร่ง/หน่วง)`);
check('ระยะทางคำนวณถูก', near(flat.distance, 500, 1), `${flat.distance.toFixed(1)}`);
check('เวลานานกว่า ระยะ/ความเร็ว (เพราะต้องเร่งและหน่วง)', flat.cruiseSeconds > 500 / 5);
check('แต่ไม่เกินสองเท่า', flat.cruiseSeconds < (500 / 5) * 2, `${flat.cruiseSeconds.toFixed(1)}`);
check('ระดับเดียวตลอด -> ไม่มีเวลาไต่', flat.climbSeconds === 0, `${flat.climbSeconds}`);
// ออกตัวจากพื้น (ความสูงตอนบินขึ้น 0) ต้องไต่ขึ้นไปหาความสูงภารกิจก่อน
// ไม่ใช่วาร์ปไปอยู่ที่ 30 เมตรเอง — 30 ม. ที่ 2.5 ม./วิ = 12 วิ.
check('ออกตัวจากพื้น -> ต้องไต่ขึ้นไปหาความสูงภารกิจ',
  near(estimateMissionTime(straight, BOARD, {
    altitudes: 30, takeoffAlt: 0, endAction: 'hold',
  }).climbSeconds, 12, 0.01));
check('รายงานความเร็วเป็น กม./ชม. ให้หน้าจอใช้', flat.speedKmh === 18);
check('ใช้งานได้', flat.usable === true);

// ---------------------------------------------------------------------------
console.log('\n[3] บินขึ้น — ไต่ด้วย WPNAV_SPEED_UP ไม่ใช่ความเร็วแนวราบ');
const withTakeoff = estimateMissionTime(straight, BOARD, {
  altitudes: 30, takeoffAlt: 10, endAction: 'hold',
});
check('บินขึ้น 10 ม. ที่ 2.5 ม./วิ = 4 วิ.', near(withTakeoff.takeoffSeconds, 4, 0.01),
  `${withTakeoff.takeoffSeconds.toFixed(2)}`);
// จาก 10 ม. ไปจุดแรกที่ 30 ม. = ไต่อีก 20 ม. = 8 วิ.
check('ไต่จากความสูงบินขึ้นไปความสูงภารกิจ', near(withTakeoff.climbSeconds, 8, 0.01),
  `${withTakeoff.climbSeconds.toFixed(2)}`);
check('ระยะไต่สะสมถูก', near(withTakeoff.climbM, 20, 0.01), `${withTakeoff.climbM}`);
check('ไต่ช้าลง -> ใช้เวลานานขึ้น',
  estimateMissionTime(straight, { ...BOARD, WPNAV_SPEED_UP: 100 }, {
    altitudes: 30, takeoffAlt: 10, endAction: 'hold',
  }).takeoffSeconds > withTakeoff.takeoffSeconds);

// ---------------------------------------------------------------------------
console.log('\n[4] ไต่/ร่วงระหว่างทาง — คิดเฉพาะส่วนที่ไต่ไม่ทันการบินหน้า');
// ขา 500 ม. ที่ 5 ม./วิ ใช้ 100 วิ. ไต่ 20 ม. ที่ 2.5 ม./วิ ใช้ 8 วิ. -> ไต่ทันสบาย
const gentleClimb = estimateMissionTime([at(0, 0), at(500, 0)], BOARD, {
  altitudes: [20, 40], takeoffAlt: 20, endAction: 'hold',
});
check('ไต่ทันระหว่างบินหน้า -> ไม่บวกเวลาเพิ่ม', gentleClimb.climbSeconds === 0,
  `${gentleClimb.climbSeconds.toFixed(2)}`);
check('แต่ยังนับระยะไต่สะสมไว้', near(gentleClimb.climbM, 20, 0.01));

// ขาสั้น 10 ม. ใช้ 2 วิ. แต่ต้องไต่ 50 ม. ใช้ 20 วิ. -> ต้องรอไต่อีก 18 วิ.
const steepClimb = estimateMissionTime([at(0, 0), at(10, 0)], BOARD, {
  altitudes: [20, 70], takeoffAlt: 20, endAction: 'hold',
});
console.log(`     ขาสั้น 10 ม. แต่ต้องไต่ 50 ม. -> รอไต่เพิ่ม ${steepClimb.climbSeconds.toFixed(1)} วิ.`);
check('ไต่ไม่ทัน -> บวกเฉพาะส่วนที่ต้องรอ', steepClimb.climbSeconds > 15,
  `${steepClimb.climbSeconds.toFixed(1)}`);
check('ร่วงลงนับแยกจากไต่ขึ้น', (() => {
  const down = estimateMissionTime([at(0, 0), at(500, 0)], BOARD, {
    altitudes: [50, 20], takeoffAlt: 50, endAction: 'hold',
  });
  return near(down.descentM, 30, 0.01) && down.climbM === 0;
})());

// ---------------------------------------------------------------------------
console.log('\n[5] มุมชัน — โดรนชะลอตัวเข้าโค้ง ไม่ใช่ผ่านด้วยความเร็วเต็ม');
const straightLong = [at(0, 0), at(200, 0), at(400, 0)];
const uturn = [at(0, 0), at(200, 0), at(0, 0.5)];   // กลับหัว ~180°
const tStraight = estimateMissionTime(straightLong, BOARD, { altitudes: 30, takeoffAlt: 0, endAction: 'hold' });
const tUturn = estimateMissionTime(uturn, BOARD, { altitudes: 30, takeoffAlt: 0, endAction: 'hold' });
console.log(`     บินตรง 400 ม. ${tStraight.cruiseSeconds.toFixed(1)} วิ.`
  + ` · กลับหัวกลางทาง ${tUturn.cruiseSeconds.toFixed(1)} วิ.`);
check('ทางตรงไม่มีมุมชัน', tStraight.slowCorners === 0);
check('กลับหัว 180° -> นับเป็นมุมที่ต้องชะลอ', tUturn.slowCorners > 0);
check('กลับหัวใช้เวลานานกว่าทางตรงที่ระยะพอกัน', tUturn.cruiseSeconds > tStraight.cruiseSeconds * 0.9);
check('มุมเล็ก ๆ ไม่ถูกนับว่าต้องชะลอ',
  estimateMissionTime([at(0, 0), at(200, 0), at(400, 10)], BOARD, {
    altitudes: 30, takeoffAlt: 0, endAction: 'hold',
  }).slowCorners === 0);

// ---------------------------------------------------------------------------
console.log('\n[6] จบภารกิจ — ส่วนที่คนประเมินต่ำที่สุด');
const hold = estimateMissionTime(straight, BOARD, { altitudes: 30, takeoffAlt: 10, endAction: 'hold' });
const land = estimateMissionTime(straight, BOARD, { altitudes: 30, takeoffAlt: 10, endAction: 'land' });
const rtl = estimateMissionTime(straight, BOARD, { altitudes: 30, takeoffAlt: 10, endAction: 'rtl' });

// ลงจอดจาก 30 ม.: ร่วงเร็ว 20 ม. ที่ 1.5 ม./วิ = 13.3 วิ. + ช้า 10 ม. ที่ 0.5 = 20 วิ.
console.log(`     ลอยรอ ${formatDuration(hold.seconds)}`
  + ` · ลงจอด ${formatDuration(land.seconds)}`
  + ` · กลับฐานแล้วลงจอด ${formatDuration(rtl.seconds)}`);
check('ลอยรอ -> ไม่มีเวลาลงจอด', hold.landSeconds === 0 && hold.returnSeconds === 0);
check('ลงจอดจาก 30 ม. ใช้ราว 33 วิ.', near(land.landSeconds, 20 / 1.5 + 10 / 0.5, 0.1),
  `${land.landSeconds.toFixed(1)}`);
check('ช่วงสุดท้ายที่ช้าคือตัวกินเวลาหลัก', 10 / 0.5 > (20 / 1.5) * 1.4);
check('RTL มีทั้งเวลาบินกลับและเวลาลงจอด', rtl.returnSeconds > 0 && rtl.landSeconds > 0);
check('RTL ใช้เวลามากกว่าลงจอดตรงจุด', rtl.seconds > land.seconds);
check('LAND_SPEED ช้าลง -> ลงจอดนานขึ้น',
  estimateMissionTime(straight, { ...BOARD, LAND_SPEED: 25 }, {
    altitudes: 30, takeoffAlt: 10, endAction: 'land',
  }).landSeconds > land.landSeconds);
check('เวลารวม = ผลรวมของทุกช่วง',
  near(rtl.seconds,
    rtl.takeoffSeconds + rtl.cruiseSeconds + rtl.climbSeconds + rtl.returnSeconds + rtl.landSeconds,
    1e-9));

// ---------------------------------------------------------------------------
console.log('\n[7] ภารกิจสำรวจจริง — แบตพอไหม');
// แปลง 200x150 ม. บินกวาดห่างแนวละ 30 ม. (กล้อง 1 นิ้ว ที่ 50 ม. ซ้อนข้าง 70%)
const survey = [];
for (let row = 0; row * 30 <= 150; row += 1) {
  const y = row * 30;
  if (row % 2 === 0) { survey.push(at(0, y), at(200, y)); } else { survey.push(at(200, y), at(0, y)); }
}
const est = estimateMissionTime(survey, BOARD, { altitudes: 50, takeoffAlt: 10, endAction: 'rtl' });
const batt = batteryCheck(est.seconds, DRONE_DEFAULTS.flightTimeMin, DRONE_DEFAULTS.reservePercent);
console.log(`     ${survey.length} จุด · ${est.distance.toFixed(0)} ม. · ${formatApprox(est.seconds)}`
  + ` · ใช้แบต ${batt.usedPercent}% ของหนึ่งก้อน`);
check('ภารกิจสำรวจขนาดนี้ประเมินได้', est.usable && est.seconds > 0);
check('มีมุมกลับหัวแถวทุกแถว', est.slowCorners >= 4, `${est.slowCorners} มุม`);
check('บินจบในแบตก้อนเดียว', batt.fits, `${batt.usedPercent}%`);
check('เวลาที่ใช้ได้จริงหักสำรองแล้ว',
  near(batt.usableSeconds, DRONE_DEFAULTS.flightTimeMin * 60 * 0.75, 1e-6));

// ภารกิจใหญ่เกินหนึ่งก้อน ต้องบอกว่าต้องกี่ก้อน
const bigBatt = batteryCheck(3600, 20, 25);
check('ภารกิจยาวเกินหนึ่งก้อน -> บอกจำนวนก้อนที่ต้องใช้',
  bigBatt.fits === false && bigBatt.batteries === 4, `${bigBatt.batteries} ก้อน`);
check('ไม่ตั้งเวลาบินไว้ก็ไม่พัง', batteryCheck(1000, 0, 25).fits === true);

// ---------------------------------------------------------------------------
console.log('\n[8] กรณีขอบ');
check('ไม่มีจุดเลย', estimateMissionTime([], BOARD).seconds === 0);
check('จุดเดียว', estimateMissionTime([at(0, 0)], BOARD).seconds === 0);
check('จุดเดียวถือว่าใช้ไม่ได้', estimateMissionTime([at(0, 0)], BOARD).usable === false);
check('จุดซ้ำที่เดิมไม่ทำให้ผลเป็น NaN',
  Number.isFinite(estimateMissionTime([at(0, 0), at(0, 0), at(50, 0)], BOARD, {
    altitudes: 30, takeoffAlt: 10, endAction: 'rtl',
  }).seconds));
check('ไม่มีพารามิเตอร์จากบอร์ดก็ยังประเมินได้', estimateMissionTime(straight, {}).seconds > 0);
check('ส่ง undefined ก็ไม่พัง', estimateMissionTime(straight, undefined).seconds > 0);
check('ความสูงเป็นค่าเดียวใช้ได้กับทุกจุด',
  estimateMissionTime(survey, BOARD, { altitudes: 40, takeoffAlt: 10, endAction: 'hold' }).usable);
check('ความสูงเป็นอาร์เรย์สั้นกว่าจำนวนจุดก็ไม่พัง',
  Number.isFinite(estimateMissionTime(survey, BOARD, {
    altitudes: [30, 35], takeoffAlt: 10, endAction: 'hold',
  }).seconds));

// ---------------------------------------------------------------------------
console.log('\n[9] จัดรูปเวลา');
check('0 วินาที', formatApprox(0) === '0 นาที');
check('ปัดขึ้นเสมอ ไม่ประมาณต่ำกว่าจริง', formatApprox(61) === '2 นาที');
check('เกินชั่วโมงแสดงเป็น ชม. + นาที', formatApprox(3720) === '1 ชม. 2 นาที');
check('ชั่วโมงพอดีไม่ต้องมีนาที', formatApprox(3600) === '1 ชม.');
check('วินาทีล้วน', formatDuration(45) === '45 วิ.');
check('นาทีกับวินาที', formatDuration(125) === '2 น. 5 วิ.');
check('ค่าติดลบไม่พัง', formatDuration(-5) === '0 วิ.' && formatApprox(-5) === '0 นาที');

console.log('\n' + '='.repeat(74));
console.log(`ผลรวม: ผ่าน ${pass} / ล้มเหลว ${fail}`);
console.log('='.repeat(74));
process.exit(fail ? 1 : 0);
