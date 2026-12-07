// ความสูงของภารกิจโดรน — ส่วนที่ระบบรถไม่มีเลย
//
// ทำไมต้องมีชุดนี้
// ---------------
// ในระบบรถ ความสูงเป็นตัวเลขที่เขียนลงไฟล์เพื่อให้เปิดใน Mission Planner ได้
// เท่านั้น ตั้งเป็น 0 ก็ไม่มีอะไรเกิดขึ้น  ของโดรนมันคือคำสั่งจริง — จุดที่
// ความสูงเป็น 0 แปลว่า "บินลงไปที่ระดับจุดปล่อย" ซึ่งจบด้วยการชน
//
// ความผิดพลาดแบบนี้มองไม่เห็นบนแผนที่เลย เพราะแผนที่เป็นภาพสองมิติ เส้นทาง
// ที่ความสูง 0 กับที่ความสูง 30 เมตรวาดออกมาเหมือนกันทุกพิกเซล  ชุดทดสอบนี้
// กับด่านตรวจใน lib/altitude.js จึงเป็นสิ่งเดียวที่จับได้
import {
  ALT_MODES, buildAltitudes, checkAltitudes, altitudeSummary, pointKey,
} from '../src/lib/altitude.js';
import { surveyPlan, altitudeForGsd, estimatePhotoCount, findCamera } from '../src/lib/survey.js';
import { droneFootprint } from '../src/lib/drone.js';
import { DRONE_DEFAULTS, MAX_LEGAL_ALT_M } from '../src/config.js';

let pass = 0, fail = 0;
const check = (name, cond, detail = '') => {
  if (cond) pass++;
  else { fail++; console.log(`  x FAIL: ${name} ${detail}`); }
};
const near = (a, b, tol) => Math.abs(a - b) <= tol;

/** พิกัดจากระยะเป็นเมตร (x = ตะวันออก, y = เหนือ) */
const LAT0 = 18.8, LNG0 = 98.4373;
const at = (x, y) => [LAT0 + y / 111320, LNG0 + x / (111320 * Math.cos(LAT0 * Math.PI / 180))];

console.log('='.repeat(74));
console.log('  ความสูงของภารกิจโดรน');
console.log('='.repeat(74));

// ---------------------------------------------------------------------------
console.log('\n[1] ระดับเดียวตลอด — งานสำรวจ/ต่อภาพต้องใช้แบบนี้');
const PTS = [at(0, 0), at(100, 0), at(100, 50), at(0, 50)];
const level = buildAltitudes(PTS, { mode: 'level', cruiseAlt: 40 });
check('ได้ความสูงครบทุกจุด', level.length === PTS.length);
check('ทุกจุดสูงเท่ากัน', level.every((a) => a === 40), level.join(','));
check('มาตราส่วนของภาพคงที่ (ค่าสูงสุด = ค่าต่ำสุด)',
  Math.max(...level) === Math.min(...level));

// ---------------------------------------------------------------------------
console.log('\n[2] ไต่ระดับตลอดเส้นทาง — ต้องไล่ตามระยะทาง ไม่ใช่ตามลำดับจุด');
/**
 * ความต่างนี้สำคัญมากกับเส้นทางกวาดพื้นที่
 *
 * เส้นทางกวาดมีจุดกระจุกอยู่ตรงหัวแถวเป็นสิบจุด แต่กลางแถวยาวเป็นร้อยเมตร
 * มีแค่สองจุด  ถ้าไล่ความสูงตามลำดับจุด โดรนจะไต่เกือบทั้งหมดตรงหัวแถว
 * แล้วบินระนาบยาว ๆ ซึ่งไม่ใช่ "ไต่ตลอดเส้นทาง" อย่างที่ผู้ใช้สั่ง
 */
// จุดกระจุกสามจุดแรกในช่วง 10 ม. แล้วยาวไปอีก 990 ม.
const CLUSTERED = [at(0, 0), at(5, 0), at(10, 0), at(1000, 0)];
const ramp = buildAltitudes(CLUSTERED, { mode: 'ramp', cruiseAlt: 20, endAlt: 120 });
console.log(`     ความสูงที่ได้: ${ramp.join(' -> ')} ม.`);
check('จุดแรกได้ความสูงต้นทาง', ramp[0] === 20);
check('จุดสุดท้ายได้ความสูงปลายทาง', ramp[ramp.length - 1] === 120);
check('ไต่ตามระยะ: จุดที่กระจุกกันยังอยู่ต่ำ ๆ', ramp[2] < 25, `${ramp[2]}`);
check('ไม่ได้ไล่ตามลำดับจุด (ถ้าไล่ตามลำดับ จุดที่ 3 จะเป็น 86.7)', ramp[2] < 40);
check('เรียงจากน้อยไปมากตลอด', ramp.every((a, i) => i === 0 || a >= ramp[i - 1]));

const rampDown = buildAltitudes(PTS, { mode: 'ramp', cruiseAlt: 60, endAlt: 20 });
check('ไต่ลงก็ทำได้', rampDown[0] === 60 && rampDown[rampDown.length - 1] === 20);

// ---------------------------------------------------------------------------
console.log('\n[3] กำหนดรายจุดเอง — ต้องผูกกับ "ตำแหน่ง" ไม่ใช่ "ลำดับ"');
const K = (i) => pointKey(PTS[i]);
const manual = buildAltitudes(PTS, {
  mode: 'level', cruiseAlt: 30, overrides: { [K(1)]: 55, [K(3)]: 12 },
});
check('จุดที่กำหนดเองใช้ค่าที่ตั้ง', manual[1] === 55 && manual[3] === 12);
check('จุดที่ไม่ได้กำหนดยังใช้ค่ากลาง', manual[0] === 30 && manual[2] === 30);
check('ค่าที่กำหนดเองทับได้แม้อยู่โหมดไต่ระดับ',
  buildAltitudes(PTS, { mode: 'ramp', cruiseAlt: 20, endAlt: 60, overrides: { [K(2)]: 99 } })[2] === 99);
check('คีย์ที่ไม่มีจุดรองรับถูกเมิน ไม่ทำให้ความยาวเพี้ยน',
  buildAltitudes(PTS, {
    mode: 'level', cruiseAlt: 30, overrides: { '1.0000000,1.0000000': 50, ขยะ: 10 },
  }).length === 4);
check('ค่าที่ไม่ใช่ตัวเลขถูกเมิน',
  buildAltitudes(PTS, { mode: 'level', cruiseAlt: 30, overrides: { [K(1)]: 'abc' } })[1] === 30);
check('มีโหมดให้เลือกครบสามแบบ', ALT_MODES.length === 3);

check('คีย์ของจุดละเอียดระดับเซนติเมตร (ตรงกับ degE7 ที่ส่งลงสาย)',
  pointKey([18.81122971, 98.44264121]) === '18.8112297,98.4426412');
check('จุดที่ต่างกันได้คีย์ต่างกัน', pointKey(PTS[0]) !== pointKey(PTS[1]));
check('จุดเสียคืน null ไม่ throw',
  pointKey(null) === null && pointKey([]) === null && pointKey(['x', 'y']) === null);

/**
 * ตัวลดจุดตัดจุดออก แล้วความสูงต้องไม่ย้ายไปอยู่กับจุดอื่น
 *
 * นี่คือบั๊กจริงที่เคยมี: override ผูกด้วยลำดับจุด  ผู้ใช้ตั้งความสูงให้จุดหนึ่ง
 * แล้วไปปรับ "ระยะขาสั้นสุด" ตัวลดจุดตัดจุดก่อนหน้าออก ทุกจุดเลื่อนขึ้นหนึ่งช่อง
 * ความสูง 80 ม. จึงไปอยู่กับจุดคนละที่กันเงียบ ๆ โดยผู้ใช้ไม่ได้สั่งอะไรเลย
 * — เป็นคำสั่งให้โดรนบินผิดความสูงผิดตำแหน่ง ซึ่งมองไม่เห็นบนแผนที่สองมิติ
 */
const OV = { [K(2)]: 80 };
const beforeCut = buildAltitudes(PTS, { mode: 'level', cruiseAlt: 30, overrides: OV });
const afterCut = buildAltitudes(
  [PTS[0], PTS[2], PTS[3]],           // จุดที่ 1 ถูกตัดออก ลำดับเลื่อนหมด
  { mode: 'level', cruiseAlt: 30, overrides: OV }
);
check('ก่อนตัดจุด: ความสูงอยู่ที่จุดที่ตั้งไว้', beforeCut[2] === 80);
check('หลังตัดจุด: ความสูงยังอยู่กับจุดเดิม (ที่เลื่อนมาเป็นลำดับที่ 1)',
  afterCut[1] === 80, afterCut.join(','));
check('หลังตัดจุด: ไม่มีจุดอื่นได้ความสูงนั้นไปโดยไม่ได้ตั้ง',
  afterCut.filter((a) => a === 80).length === 1, afterCut.join(','));

// จุดที่ถูกตัดออกไปเลย ค่าที่ตั้งไว้ต้องหายไปเอง ไม่ไปทับใคร
const gone = buildAltitudes([PTS[0], PTS[1], PTS[3]], {
  mode: 'level', cruiseAlt: 30, overrides: OV,
});
check('จุดที่ตั้งค่าไว้ถูกตัดออก -> ค่านั้นไม่ถูกใช้กับจุดอื่น',
  gone.every((a) => a === 30), gone.join(','));

// ---------------------------------------------------------------------------
console.log('\n[4] ด่านตรวจความปลอดภัย — ตัวที่กันโดรนตกจริง ๆ');
const zero = checkAltitudes([30, 0, 30], { minAlt: 3, takeoffAlt: 10 });
check('ความสูง 0 = อันตราย ไม่ใช่แค่คำเตือน', zero.errors.length > 0 && zero.ok === false);
check('บอกจำนวนจุดที่มีปัญหา', zero.errors[0].includes('1 จุด'), zero.errors[0]);

const negative = checkAltitudes([30, -5], { minAlt: 3, takeoffAlt: 10 });
check('ความสูงติดลบก็เป็นอันตราย', negative.errors.length > 0);

const low = checkAltitudes([2, 2.5], { minAlt: 3, takeoffAlt: 1 });
check('ต่ำกว่าเกณฑ์แต่ยังมากกว่า 0 = คำเตือน ไม่ใช่อันตราย',
  low.errors.length === 0 && low.warnings.length > 0 && low.ok === true);

const fence = checkAltitudes([50, 120], { minAlt: 3, takeoffAlt: 10, fenceAltMax: 100 });
check('เกินรั้วความสูงในบอร์ด = อันตราย (บอร์ดจะบังคับ RTL กลางภารกิจ)',
  fence.errors.some((e) => e.includes('FENCE_ALT_MAX')));

const legal = checkAltitudes([50, 95], { minAlt: 3, takeoffAlt: 10, legalMax: MAX_LEGAL_ALT_M });
check('เกินเพดานตามกฎหมาย = คำเตือน (บางภารกิจมีใบอนุญาต)',
  legal.errors.length === 0 && legal.warnings.some((w) => w.includes('กฎการบินโดรน')));
check('เพดานตามกฎหมายไทยคือ 90 เมตร', MAX_LEGAL_ALT_M === 90);

const tooHighTakeoff = checkAltitudes([10, 12], { minAlt: 3, takeoffAlt: 40 });
check('บินขึ้นสูงกว่าทุกจุดในเส้นทาง -> เตือนว่าจะไต่แล้วร่วงทันที',
  tooHighTakeoff.warnings.some((w) => w.includes('ร่วงลงทันที')));

/**
 * ความสูงแบบ AMSL เทียบกับ 0 ไม่ได้ เพราะ 0 คือระดับน้ำทะเล ไม่ใช่พื้นดิน
 * พื้นที่ต่ำกว่าระดับน้ำทะเลมีจริง (และพื้นที่ภาคเหนือหลายแห่งสูงกว่า 300 ม. AMSL)
 */
const amsl = checkAltitudes([340, 0], { minAlt: 3, takeoffAlt: 10, frameId: 'absolute' });
check('เฟรม AMSL ไม่เอาเกณฑ์ "ต่ำกว่า 0 = ชนพื้น" มาใช้', amsl.errors.length === 0);
check('รายการว่างไม่พัง', checkAltitudes([]).ok === true);

// ---------------------------------------------------------------------------
console.log('\n[5] สรุประยะไต่/ร่วง — ตัวกินแบตที่ระยะทางแนวราบมองไม่เห็น');
const sum = altitudeSummary([30, 50, 30, 60], 10);
// 10 -> 30 (+20) -> 50 (+20) -> 30 (-20) -> 60 (+30)
check('ไต่ขึ้นสะสม = 70 ม.', sum.climbM === 70, `${sum.climbM}`);
check('ร่วงลงสะสม = 20 ม.', sum.descentM === 20, `${sum.descentM}`);
check('ช่วงความสูงถูก', sum.min === 30 && sum.max === 60);
check('รู้ว่าไม่ใช่ระดับเดียว', sum.flat === false);
check('นับขาแรกจากความสูงตอนบินขึ้นด้วย', altitudeSummary([30], 10).climbM === 20);
check('ระดับเดียวตลอดถูกตั้งธงว่า flat', altitudeSummary([30, 30, 30], 30).flat === true);
check('รายการว่างไม่พัง', altitudeSummary([]).climbM === 0);

// ---------------------------------------------------------------------------
console.log('\n[6] ระยะห่างแนวบินจากกล้อง — แทน "ความกว้างหน้าตัดหญ้า" ของระบบรถ');
/**
 * เซนเซอร์ 1 นิ้ว (13.2 x 8.8 มม.) เลนส์ 8.8 มม. ที่ความสูง 50 ม.
 *   ภาพกว้าง = 13.2 x 50 / 8.8 = 75 ม.
 *   ซ้อนข้าง 70% -> ระยะห่างแนวบิน = 75 x 0.3 = 22.5 ม.
 *   GSD = 75 / 5472 x 100 = 1.37 ซม./พิกเซล
 */
const cam = findCamera('air2s');
const sv = surveyPlan({ camera: cam, altitude: 50, sideOverlap: 70, frontOverlap: 80 });
console.log(`     ที่ 50 ม.: ภาพ ${sv.footprintW.toFixed(1)} x ${sv.footprintH.toFixed(1)} ม.`
  + ` · แนวบินห่าง ${sv.lineSpacing.toFixed(1)} ม. · GSD ${sv.gsd.toFixed(2)} ซม./พิกเซล`);
check('ความกว้างภาพบนพื้นถูก', near(sv.footprintW, 75, 0.01), `${sv.footprintW}`);
check('ระยะห่างแนวบินหักส่วนซ้อนแล้ว', near(sv.lineSpacing, 22.5, 0.01), `${sv.lineSpacing}`);
check('ระยะกดชัตเตอร์หักส่วนซ้อนหน้า-หลังแล้ว', near(sv.triggerDistance, 10, 0.01),
  `${sv.triggerDistance}`);
check('GSD ถูก', near(sv.gsd, 1.37, 0.01), `${sv.gsd.toFixed(3)}`);

// บินสูงขึ้นสองเท่า -> ทุกอย่างเป็นสองเท่า (ครอบคลุมเร็วขึ้นแต่ภาพหยาบลง)
const sv100 = surveyPlan({ camera: cam, altitude: 100, sideOverlap: 70, frontOverlap: 80 });
check('บินสูงขึ้นสองเท่า -> แนวบินห่างขึ้นสองเท่า',
  near(sv100.lineSpacing, sv.lineSpacing * 2, 0.01));
check('บินสูงขึ้นสองเท่า -> ภาพหยาบลงสองเท่า', near(sv100.gsd, sv.gsd * 2, 0.01));

// ซ้อนมากขึ้น -> แนวบินถี่ขึ้น -> บินนานขึ้นแต่ต่อภาพติดแน่นอนกว่า
check('ซ้อนข้างมากขึ้น -> แนวบินถี่ขึ้น',
  surveyPlan({ camera: cam, altitude: 50, sideOverlap: 85 }).lineSpacing < sv.lineSpacing);
check('ไม่ซ้อนเลย -> แนวบินห่างเท่าความกว้างภาพพอดี',
  near(surveyPlan({ camera: cam, altitude: 50, sideOverlap: 0 }).lineSpacing, 75, 0.01));

check('ความสูงเป็น 0 -> คำนวณไม่ได้ ต้องบอกว่าใช้ไม่ได้',
  surveyPlan({ camera: cam, altitude: 0 }).usable === false);
check('กล้องไม่มีข้อมูล -> ใช้ไม่ได้', surveyPlan({ camera: {}, altitude: 50 }).usable === false);
check('หากล้องไม่เจอ -> คืนตัวแรกแทนที่จะพัง', findCamera('ไม่มีจริง') === findCamera('air2s'));

// ---------------------------------------------------------------------------
console.log('\n[7] ย้อนสูตร: อยากได้ภาพละเอียดเท่านี้ ต้องบินสูงเท่าไร');
// วิธีวางแผนที่ตรงกับงานจริงมากกว่าการเดาความสูงแล้วมาดูว่าได้อะไร
const altFor2cm = altitudeForGsd(cam, 2);
console.log(`     อยากได้ 2 ซม./พิกเซล -> ต้องบินสูง ${altFor2cm.toFixed(1)} ม.`);
check('ย้อนสูตรแล้วได้ความสูงที่สมเหตุสมผล', altFor2cm > 50 && altFor2cm < 100);
check('เอาความสูงที่ได้ไปคำนวณกลับ ต้องได้ GSD เดิม',
  near(surveyPlan({ camera: cam, altitude: altFor2cm }).gsd, 2, 0.001));
check('ขอความละเอียดสูงขึ้น -> ต้องบินต่ำลง', altitudeForGsd(cam, 1) < altFor2cm);
check('ค่าที่ใช้ไม่ได้คืน 0 ไม่ throw', altitudeForGsd(cam, 0) === 0 && altitudeForGsd({}, 2) === 0);

console.log('\n[8] จำนวนภาพที่จะถ่าย — เผื่อการ์ดความจำและเวลาประมวลผล');
check('บิน 1000 ม. กดทุก 10 ม. = 101 ภาพ', estimatePhotoCount(1000, 10) === 101);
check('ระยะกดเป็น 0 -> คืน 0 ไม่หารด้วยศูนย์', estimatePhotoCount(1000, 0) === 0);

// ---------------------------------------------------------------------------
console.log('\n[9] ขนาดตัวโดรน — ใช้ตรวจระยะเฉี่ยวเขตห้ามบิน');
const foot = droneFootprint(0.45, 1.0);
check('ระยะที่ต้องเผื่อ = รัศมีตัวโดรน + ค่าเผื่อ', foot.halfWidth === 1.45);
check('โดรนสมมาตร: เผื่อตอนบินตรงเท่ากับตอนหมุนหัว', foot.halfWidth === foot.pivotRadius);
check('ค่าปริยายของระบบใช้ได้จริง', droneFootprint().halfWidth > 0);
check('ระยะเผื่อรอบเขตห้ามบินที่ตั้งไว้กว้างพอสำหรับโดรนขนาดปริยาย',
  DRONE_DEFAULTS.obstacleClearance >= droneFootprint().halfWidth,
  `${DRONE_DEFAULTS.obstacleClearance} vs ${droneFootprint().halfWidth}`);

// ---------------------------------------------------------------------------
console.log('\n[10] ค่าปริยายของระบบต้องปลอดภัยตั้งแต่แกะกล่อง');
const defaults = checkAltitudes(
  buildAltitudes(PTS, { mode: 'level', cruiseAlt: DRONE_DEFAULTS.cruiseAlt }),
  { minAlt: DRONE_DEFAULTS.minAlt, takeoffAlt: DRONE_DEFAULTS.takeoffAlt }
);
check('ค่าปริยายผ่านด่านความปลอดภัยโดยไม่มีอันตรายหรือคำเตือน',
  defaults.errors.length === 0 && defaults.warnings.length === 0);
check('ความสูงภารกิจปริยายไม่เกินเพดานตามกฎหมาย',
  DRONE_DEFAULTS.cruiseAlt <= MAX_LEGAL_ALT_M);
check('ความสูงตอนบินขึ้นปริยายต่ำกว่าความสูงภารกิจ',
  DRONE_DEFAULTS.takeoffAlt < DRONE_DEFAULTS.cruiseAlt);
check('ความสูงขั้นต่ำที่ถือว่าปลอดภัยมากกว่า 0',
  DRONE_DEFAULTS.minAlt > 0);

console.log('\n' + '='.repeat(74));
console.log(`ผลรวม: ผ่าน ${pass} / ล้มเหลว ${fail}`);
console.log('='.repeat(74));
process.exit(fail ? 1 : 0);
