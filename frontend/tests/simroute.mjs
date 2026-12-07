// ==========================================================================
// ทดสอบเส้นทางของการจำลองการบิน
// ==========================================================================
//
// สิ่งที่ต้องกันไว้
// --------------
// ตัวจำลองมีไว้ตอบคำถามเดียว: "โดรนจะบินตามที่เราวาดไว้ไหม"
// ถ้ามันแสดงคนละอย่างกับภารกิจที่อัปโหลดจริง มันจะแย่กว่าไม่มีตัวจำลองเลย
// เพราะผู้ใช้จะเชื่อสิ่งที่เห็นแล้วปล่อยโดรนขึ้นไปทั้งที่แผนไม่ใช่อย่างนั้น
//
// ไฟล์นี้จึงเทียบ buildSimRoute() กับ buildMissionItems() ตัวต่อตัว —
// ลำดับจุด พิกัด และกรณีถอยไปใช้ RTL ต้องตรงกันทุกกรณี
import { buildSimRoute, simGroundAlt, SIM_PHASES } from '../src/lib/simRoute.js';
import { buildMissionItems } from '../src/lib/missionFormat.js';
import { checkReturnPath, returnPathStats } from '../src/lib/returnPath.js';
import { deliverySimNodes, makeStop } from '../src/lib/delivery.js';
import { patrolSimNodes } from '../src/lib/patrol.js';
import { buildKeepOut } from '../src/lib/simplify.js';
import { MAV_CMD } from '../src/config.js';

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

console.log('='.repeat(74));
console.log('  เส้นทางของการจำลองการบิน');
console.log('='.repeat(74));

const PTS = [
  [18.7910, 98.4283],
  [18.7920, 98.4293],
  [18.7930, 98.4303],
];
const ALTS = [30, 30, 30];
const RET = [[18.7935, 98.4298], [18.7915, 98.4278]];
const STATION = [18.7905, 98.4278];
const HOME = [18.7900, 98.4273];

const BASE = {
  points: PTS,
  altitudes: ALTS,
  autoTakeoff: true,
  takeoffAlt: 10,
  home: HOME,
};

const phasesOf = (route) => [...new Set(route.map((n) => n.phase))];
const ofPhase = (route, p) => route.filter((n) => n.phase === p);

// ===========================================================================
head('1. โครงสร้างพื้นฐาน');
// ===========================================================================
{
  const r = buildSimRoute({ ...BASE, endAction: 'rtl' });

  ok('เริ่มที่พื้น (ความสูง 0)', r[0].alt === 0, String(r[0].alt));
  ok('เริ่มที่ตำแหน่ง HOME ไม่ใช่จุดแรกของภารกิจ',
    r[0].lat === HOME[0] && r[0].lng === HOME[1]);
  ok('จุดที่สองคือไต่ขึ้นตรงที่เดิม',
    r[1].lat === HOME[0] && r[1].alt === 10, `${r[1].lat}/${r[1].alt}`);
  ok('ไต่ขึ้นตรง ๆ ไม่ไต่เฉียงไปหาจุดแรก',
    r[0].lat === r[1].lat && r[0].lng === r[1].lng);
  ok('จบที่พื้น', r[r.length - 1].alt === 0, String(r[r.length - 1].alt));
  ok('ทุกจุดมีความสูงเป็นตัวเลขจริง', r.every((n) => Number.isFinite(n.alt)));
  ok('ทุกจุดมีพิกัดเป็นตัวเลขจริง',
    r.every((n) => Number.isFinite(n.lat) && Number.isFinite(n.lng)));
  ok('ทุกช่วงที่ใช้มีนิยามใน SIM_PHASES',
    r.every((n) => SIM_PHASES[n.phase]), phasesOf(r).join(','));

  ok('ไม่มีจุดบิน -> ได้เส้นทางว่าง', buildSimRoute({ ...BASE, points: [] }).length === 0);

  const noTo = buildSimRoute({ ...BASE, autoTakeoff: false, endAction: 'hold' });
  ok('ปิดบินขึ้นอัตโนมัติ -> ไม่มีช่วงบินขึ้น',
    ofPhase(noTo, 'takeoff').length === 0);
  ok("endAction 'hold' -> ไม่มีช่วงลงจอด", ofPhase(noTo, 'land').length === 0);
}

// ===========================================================================
head('2. ขากลับตามเส้นที่วาด — หัวใจของงานนี้');
// ===========================================================================
{
  const r = buildSimRoute({
    ...BASE,
    endAction: 'path',
    returnPath: RET,
    returnAlt: 45,
    station: STATION,
    stationHoverAlt: 12,
  });

  const ret = ofPhase(r, 'return');
  ok('มีช่วงบินกลับตามเส้นที่วาด', ret.length === RET.length, String(ret.length));
  ok('จุดขากลับตรงกับเส้นที่วาดไว้ ทั้งพิกัดและลำดับ',
    ret.every((n, i) => n.lat === RET[i][0] && n.lng === RET[i][1]));
  ok('จุดขากลับใช้ความสูงขากลับ ไม่ใช่ความสูงภารกิจ',
    ret.every((n) => n.alt === 45), ret.map((n) => n.alt).join(','));

  const st = ofPhase(r, 'station');
  ok('มีจุดเข้าสถานี', st.length === 1);
  ok('จุดเข้าสถานีอยู่ตรงพิกัดสถานี',
    st[0].lat === STATION[0] && st[0].lng === STATION[1]);
  ok('จุดเข้าสถานีอยู่ที่ความสูงลอยรอ', st[0].alt === 12, String(st[0].alt));

  const land = ofPhase(r, 'land');
  ok('ลงจอดที่พิกัดสถานี',
    land.length === 1 && land[0].lat === STATION[0] && land[0].lng === STATION[1]);
  ok('ลงจอดจบที่ความสูง 0', land[0].alt === 0);

  ok('ไม่มีช่วง RTL ปนมา', ofPhase(r, 'rtl').length === 0);

  /*
    ลำดับต้องเป็น บินขึ้น -> ภารกิจ -> ขากลับ -> เข้าสถานี -> ลงจอด
    ถ้าสลับกัน หมายความว่าตัวจำลองพาโดรนกลับก่อนบินภารกิจเสร็จ
  */
  ok('ลำดับช่วงถูกต้อง',
    phasesOf(r).join(',') === 'takeoff,mission,return,station,land', phasesOf(r).join(','));
}

// ===========================================================================
head('3. ต้องตรงกับภารกิจที่อัปโหลดจริง');
// ===========================================================================
{
  /*
    ด่านสำคัญที่สุดของไฟล์นี้

    buildSimRoute กับ buildMissionItems เป็นคนละฟังก์ชัน ถ้าวันหลังแก้อันหนึ่ง
    แล้วลืมอีกอัน ตัวจำลองจะแสดงเส้นทางที่โดรนไม่ได้บินจริง
  */
  const opts = {
    endAction: 'path',
    returnPath: RET,
    returnAlt: 45,
    station: STATION,
    stationHoverAlt: 12,
    stationHoverSec: 5,
  };

  const items = buildMissionItems(PTS, {
    home: HOME, altitudes: ALTS, autoTakeoff: true, takeoffAlt: 10, ...opts,
  });
  const route = buildSimRoute({ ...BASE, ...opts });

  // พิกัดของ "จุดที่โดรนต้องไปถึง" ในภารกิจจริง (ตัด HOME กับคำสั่งที่ไม่มีพิกัด)
  const navCmds = [
    MAV_CMD.NAV_WAYPOINT, MAV_CMD.NAV_LOITER_TIME, MAV_CMD.NAV_LAND,
  ];
  const missionLL = items
    .slice(1)
    .filter((i) => navCmds.includes(i.command) && (i.lat !== 0 || i.lng !== 0))
    .map((i) => `${i.lat.toFixed(6)},${i.lng.toFixed(6)}`);

  // ฝั่งจำลองตัดช่วงบินขึ้นออก เพราะ NAV_TAKEOFF ใช้พิกัด 0,0 (ขึ้นตรงที่อยู่)
  const simLL = route
    .filter((n) => n.phase !== 'takeoff')
    .map((n) => `${n.lat.toFixed(6)},${n.lng.toFixed(6)}`);

  // จุดสถานีปรากฏสองครั้งในทั้งสองฝั่ง (ลอยรอ + ลงจอด) จึงเทียบได้ตรง ๆ
  ok('ลำดับพิกัดของตัวจำลองตรงกับภารกิจที่จะอัปโหลด',
    simLL.join(' | ') === missionLL.join(' | '),
    `sim=${simLL.length} mission=${missionLL.length}`);

  ok('ความสูงของจุดขากลับตรงกับที่อัปโหลด',
    ofPhase(route, 'return').every((n) => n.alt === 45));
}

// ===========================================================================
head('4. ลืมปักจุดลงจอด -> ต้องแสดง RTL ไม่ใช่แกล้งทำเป็นลงที่สถานี');
// ===========================================================================
{
  /*
    buildMissionItems ถอยไปใช้ RTL เมื่อเลือกโหมด 'path' แต่ไม่มีจุดสถานี
    ตัวจำลองต้องถอยตามด้วย ไม่งั้นผู้ใช้จะเห็นโดรนบินตามเส้นที่วาดในจอ
    แล้วของจริงบินเส้นตรงกลับจุดติดอาวุธ — ซึ่งเป็นความเข้าใจผิดที่อันตรายที่สุด
  */
  const r = buildSimRoute({
    ...BASE, endAction: 'path', returnPath: RET, returnAlt: 45, station: null,
  });

  ok('ไม่มีจุดสถานี -> มีช่วง RTL', ofPhase(r, 'rtl').length > 0);
  ok('ไม่มีจุดสถานี -> ไม่แสดงช่วงบินตามเส้นที่วาด',
    ofPhase(r, 'return').length === 0, String(ofPhase(r, 'return').length));
  ok('ไม่มีจุดสถานี -> ไม่มีช่วงเข้าสถานี', ofPhase(r, 'station').length === 0);
  ok('RTL จบที่ HOME',
    r[r.length - 1].lat === HOME[0] && r[r.length - 1].lng === HOME[1]);

  const items = buildMissionItems(PTS, {
    home: HOME, altitudes: ALTS, endAction: 'path', returnPath: RET, station: null,
  });
  ok('ภารกิจจริงก็ถอยไป RTL เหมือนกัน',
    items[items.length - 1].command === MAV_CMD.NAV_RETURN_TO_LAUNCH);
}

// ===========================================================================
head('5. โหมดปิดท้ายแบบอื่น');
// ===========================================================================
{
  /*
    RTL ของ ArduCopter ไต่ขึ้นเฉพาะเมื่ออยู่ "ต่ำกว่า" RTL_ALT
    ถ้าบินอยู่สูงกว่านั้นแล้ว มันคงระดับเดิมบินกลับ ไม่ลดลงมาหา RTL_ALT
  */
  const highRtl = buildSimRoute({ ...BASE, endAction: 'rtl', rtlAlt: 50 });
  const hi = ofPhase(highRtl, 'rtl');
  ok('RTL_ALT สูงกว่าความสูงภารกิจ -> ไต่ขึ้นไปที่ RTL_ALT',
    hi.every((n) => n.alt === 50), hi.map((n) => n.alt).join(','));
  ok('ไต่ขึ้นตรงจุดสุดท้ายก่อน แล้วค่อยบินกลับ',
    hi[0].lat === PTS[PTS.length - 1][0] && hi[0].lng === PTS[PTS.length - 1][1]);
  ok('จุดไต่ขึ้นกับจุดบินกลับอยู่ความสูงเดียวกัน (บินราบกลับ)',
    hi.length >= 2 && hi[0].alt === hi[1].alt);

  // RTL_ALT ต่ำกว่าความสูงภารกิจ = คงระดับเดิม ไม่ต้องลดลงมา
  const lowRtl = buildSimRoute({ ...BASE, endAction: 'rtl', rtlAlt: 25 });
  ok('RTL_ALT ต่ำกว่าความสูงภารกิจ -> คงความสูงภารกิจไว้ ไม่ลดระดับลงมา',
    ofPhase(lowRtl, 'rtl').every((n) => n.alt === 30),
    ofPhase(lowRtl, 'rtl').map((n) => n.alt).join(','));
  // ไม่ต้องไต่ = จุดไต่ซ้ำกับจุดสุดท้ายของภารกิจพอดี จึงถูกตัดทิ้งไป
  ok('ไม่ต้องไต่ -> ไม่มีจุดไต่ซ้ำค้างอยู่',
    ofPhase(lowRtl, 'rtl').length === 1, String(ofPhase(lowRtl, 'rtl').length));

  const land = buildSimRoute({ ...BASE, endAction: 'land' });
  const last = land[land.length - 1];
  ok("endAction 'land' -> ลงตรงจุดสุดท้ายของภารกิจ",
    last.phase === 'land' && last.lat === PTS[PTS.length - 1][0] && last.alt === 0);
  ok("endAction 'land' -> ไม่มีช่วง RTL", ofPhase(land, 'rtl').length === 0);
}

// ===========================================================================
head('6. ค่าที่กรอกผิดรูปแบบต้องไม่ทำให้ตัวจำลองพัง');
// ===========================================================================
{
  /*
    ช่องกรอกคืนค่าเป็นสตริงเสมอ และเป็นสตริงว่างตอนผู้ใช้ลบตัวเลขทิ้ง
    ถ้าหลุดเข้ามาเป็นความสูง จะได้ NaN แล้วหมุดจำลองจะหายไปจากแผนที่เฉย ๆ
  */
  const r = buildSimRoute({
    points: PTS,
    altitudes: '',
    autoTakeoff: true,
    takeoffAlt: '',
    endAction: 'path',
    returnPath: RET,
    returnAlt: '',
    station: STATION,
    stationHoverAlt: 'abc',
    home: HOME,
  });

  ok('ไม่มีความสูงที่เป็น NaN',
    r.every((n) => Number.isFinite(n.alt)), r.map((n) => n.alt).join(','));
  ok('ไม่มีพิกัดที่เป็น NaN',
    r.every((n) => Number.isFinite(n.lat) && Number.isFinite(n.lng)));
  ok('ความสูงไม่ติดลบ', r.every((n) => n.alt >= 0));
  ok('ความสูงขากลับว่าง -> ใช้ความสูงภารกิจแทน ไม่ใช่ 0',
    ofPhase(r, 'return').every((n) => n.alt > 0),
    ofPhase(r, 'return').map((n) => n.alt).join(','));

  // จุดที่ซ้ำกันเป๊ะ ๆ คือขายาว 0 ทั้งสองแกน ซึ่งทำให้ตัวจำลองวนอยู่กับที่
  const dup = buildSimRoute({
    points: [[18.79, 98.4273], [18.79, 98.4273], [18.7910, 98.4283]],
    altitudes: 30, autoTakeoff: false, endAction: 'hold',
  });
  ok('ตัดจุดที่ซ้ำกับจุดก่อนหน้าออก', dup.length === 2, String(dup.length));

  ok('ไม่ส่ง opts อะไรเลยก็ไม่พัง', buildSimRoute().length === 0);
}

// ===========================================================================
head('7. ต้องหยุดลอยรอเหนือสถานีเหมือนภารกิจจริง');
// ===========================================================================
{
  /*
    ภารกิจจริงใส่ NAV_LOITER_TIME p1 = วินาทีที่ให้ลอยรอ ก่อนสั่ง LAND
    ถ้าตัวจำลองบินผ่านไปเฉย ๆ ผู้ใช้จะไม่เห็นช่วงที่โดรนหยุดนิ่งรอ ซึ่งเป็น
    ช่วงที่มีไว้กันโดรนลงเยื้องแท่น — และทำให้เวลารวมที่เห็นสั้นกว่าจริง
  */
  const r = buildSimRoute({
    ...BASE,
    endAction: 'path',
    returnPath: RET,
    returnAlt: 45,
    station: STATION,
    stationHoverAlt: 12,
    stationHoverSec: 8,
  });

  const st = ofPhase(r, 'station')[0];
  ok('จุดเข้าสถานีมีเวลาลอยรอติดมาด้วย', st.holdSec === 8, String(st.holdSec));
  ok('จุดอื่นไม่มีเวลาลอยรอ',
    r.filter((n) => n.phase !== 'station').every((n) => !n.holdSec));

  // ต้องตรงกับ p1 ของ NAV_LOITER_TIME ในภารกิจจริง
  const items = buildMissionItems(PTS, {
    home: HOME, altitudes: ALTS, endAction: 'path',
    returnPath: RET, returnAlt: 45, station: STATION,
    stationHoverAlt: 12, stationHoverSec: 8,
  });
  const loiter = items.find((i) => i.command === MAV_CMD.NAV_LOITER_TIME);
  ok('เวลาลอยรอตรงกับ p1 ของ NAV_LOITER_TIME', loiter && loiter.p1 === st.holdSec,
    `sim=${st.holdSec} mission=${loiter ? loiter.p1 : '-'}`);

  /*
    ลอยรอ 0 วิ ภารกิจจริงใช้ NAV_WAYPOINT ธรรมดา ตัวจำลองก็ต้องไม่หยุด
    แต่จุดนั้นต้องไม่ถูกตัดทิ้ง เพราะความสูงต่างจากจุดก่อนหน้า
  */
  const noHold = buildSimRoute({
    ...BASE, endAction: 'path', returnPath: RET, returnAlt: 45,
    station: STATION, stationHoverAlt: 12, stationHoverSec: 0,
  });
  ok('ลอยรอ 0 วิ -> ไม่มีการหยุด', ofPhase(noHold, 'station')[0].holdSec === 0);
  ok('ลอยรอ 0 วิ -> จุดสถานียังอยู่ ไม่ถูกตัดทิ้ง',
    ofPhase(noHold, 'station').length === 1);
}

// ===========================================================================
head('8. จุดสุดท้ายของภารกิจ = จุดเริ่มของเส้นทางกลับ');
// ===========================================================================
{
  /*
    ขาแรก (จุดจบภารกิจ -> จุดแรกที่วาด) โดรนบินจริงเสมอ แต่ผู้ใช้ไม่ได้วาดเอง
    ตัวจำลองต้องเดินขานี้ด้วย ไม่ใช่วาร์ปไปโผล่ที่จุดแรกของเส้นที่วาด
  */
  const r = buildSimRoute({
    ...BASE, endAction: 'path', returnPath: RET, returnAlt: 45,
    station: STATION, stationHoverAlt: 12,
  });

  const missionNodes = ofPhase(r, 'mission');
  const lastMission = missionNodes[missionNodes.length - 1];
  const firstReturn = ofPhase(r, 'return')[0];
  const iLast = r.indexOf(lastMission);
  const iFirst = r.indexOf(firstReturn);

  ok('จุดขากลับจุดแรกต่อจากจุดภารกิจจุดสุดท้ายทันที', iFirst === iLast + 1,
    `${iLast} -> ${iFirst}`);
  ok('จุดภารกิจสุดท้ายคือจุด END จริง',
    lastMission.lat === PTS[PTS.length - 1][0] && lastMission.lng === PTS[PTS.length - 1][1]);
}

// ===========================================================================
head('9. ด่านตรวจต้องนับขาแรกจากจุด END ด้วย');
// ===========================================================================
{
  /*
    ขาแรกเป็นขาที่หลุดการตรวจได้ง่ายที่สุด เพราะไม่ได้อยู่ในลิสต์ที่ผู้ใช้วาด
    และมักเป็นขาที่ยาวที่สุดของขากลับ  ถ้าด่านมองไม่เห็นมัน เส้นทางที่ตัดผ่าน
    เขตห้ามบินตรงช่วงนั้นจะผ่านฉลุย
  */
  const END = [18.7930, 98.4303];

  // เขตห้ามบินขวางอยู่ระหว่างจุด END กับจุดแรกที่วาด
  const BLOCK = [
    [18.79250, 98.42980], [18.79250, 98.43080],
    [18.79350, 98.43080], [18.79350, 98.42980],
  ];
  const afterBlock = [[18.7915, 98.4278]];

  // ด่านตรวจรับ polygon ของ turf ที่ผ่าน buildKeepOut มาแล้ว ไม่ใช่พิกัดดิบ
  // (useMissionPlan ส่ง strictObstacles = buildKeepOut(obstacles, 0) เข้ามา)
  const keepOut = buildKeepOut([BLOCK], 0);

  const withEnd = checkReturnPath({
    endAction: 'path',
    returnPath: afterBlock,
    station: STATION,
    obstacles: keepOut,
    missionEnd: END,
  });
  const withoutEnd = checkReturnPath({
    endAction: 'path',
    returnPath: afterBlock,
    station: STATION,
    obstacles: keepOut,
  });

  ok('นับจุด END -> จับได้ว่าขาแรกตัดเขตห้ามบิน',
    withEnd.errors.some((e) => e.includes('เขตห้ามบิน')), withEnd.errors.join(' | '));
  ok('ไม่นับจุด END -> จับไม่ได้ (ยืนยันว่าเทสต์นี้ตรวจของจริง)',
    !withoutEnd.errors.some((e) => e.includes('เขตห้ามบิน')));

  // ระยะทางต้องรวมขาแรกด้วย
  const withLead = returnPathStats(RET, STATION, END);
  const noLead = returnPathStats(RET, STATION, null);
  ok('ระยะทางขากลับรวมขาแรกจากจุด END', withLead.distance > noLead.distance,
    `${withLead.distance.toFixed(0)} vs ${noLead.distance.toFixed(0)}`);
  ok('รายงานความยาวของขาแรกแยกไว้ให้ดู', withLead.leadInM > 0,
    withLead.leadInM.toFixed(0));
  ok('ไม่รู้จุด END -> ขาแรกเป็น 0 ไม่ใช่ NaN', noLead.leadInM === 0);

  // เริ่มวาดไกลจากจุด END เกินไป = เตือน
  const farStart = checkReturnPath({
    endAction: 'path',
    returnPath: [[18.8200, 98.4673]],
    station: STATION,
    missionEnd: END,
  });
  ok('เริ่มวาดไกลจากจุด END -> เตือน',
    farStart.warnings.some((w) => w.includes('ห่างจุดสุดท้ายของภารกิจ')),
    farStart.warnings.join(' | '));
}

// ===========================================================================
head('10. ลำดับจุดจำลองของงานส่งของ');
// ===========================================================================
{
  /*
    งานส่งของบินไม่เหมือนงานสำรวจ — ทุกจุดต้องลดระดับลงไปปล่อยของแล้วไต่กลับ
    ถ้าตัวจำลองใช้แค่พิกัดแนวราบ จะเห็นโดรนบินฉิวผ่านทุกจุดส่ง ซึ่งไม่ใช่
    สิ่งที่เกิดขึ้นจริง และซ่อนช่วงที่กินเวลามากที่สุดของภารกิจไปทั้งหมด
  */
  const stops = [
    makeStop(18.791, 98.4283, { dropAlt: 4, settleSec: 6 }),
    makeStop(18.792, 98.4293, { dropAlt: 5, settleSec: 4 }),
  ];
  const opts = { cruiseAlt: 35, releaseMode: 'servo', afterSec: 3 };
  const nodes = deliverySimNodes(stops, opts);

  ok('จุดละสามช่วง (เข้าใกล้ · ปล่อย · ไต่กลับ)', nodes.length === 6, String(nodes.length));
  ok('เข้าใกล้ที่ความสูงเดินทาง', nodes[0].alt === 35 && nodes[0].phase === 'mission');
  ok('ลดระดับลงไปที่ความสูงปล่อยของ', nodes[1].alt === 4 && nodes[1].phase === 'drop',
    `${nodes[1].alt}/${nodes[1].phase}`);
  ok('ลอยรอ = เวลานิ่ง + เวลารอกลไก (6+3)', nodes[1].holdSec === 9, String(nodes[1].holdSec));
  ok('ไต่กลับขึ้นความสูงเดินทาง', nodes[2].alt === 35 && nodes[2].phase === 'mission');
  ok('จุดที่สองใช้ความสูงปล่อยของตัวเอง', nodes[4].alt === 5, String(nodes[4].alt));
  ok('ทุกจุดอยู่ตรงพิกัดจุดส่ง',
    nodes.slice(0, 3).every((n) => n.lat === stops[0].lat && n.lng === stops[0].lng));

  // โหมดลงจอดที่จุดส่ง — ต้องแตะพื้นแล้วบินขึ้นใหม่
  const land = deliverySimNodes(stops, { ...opts, releaseMode: 'land', landWaitSec: 12 });
  ok('โหมดลงจอด -> มีช่วงแตะพื้น',
    land.some((n) => n.phase === 'land' && n.alt === 0));
  ok('โหมดลงจอด -> รอที่พื้นตามเวลาที่ตั้ง',
    land.some((n) => n.phase === 'land' && n.holdSec === 12));
  ok('โหมดลงจอด -> บินขึ้นใหม่หลังรอ',
    land.some((n) => n.phase === 'takeoff' && n.alt === 35));

  // จุดที่ติ๊กว่าส่งแล้วต้องไม่อยู่ในการจำลอง
  const done = deliverySimNodes([{ ...stops[0], done: true }, stops[1]], opts);
  ok('จุดที่ส่งแล้วไม่อยู่ในการจำลอง', done.length === 3, String(done.length));

  // ต่อเข้า buildSimRoute แล้วต้องได้เส้นทางเต็มที่ลงจอดจริง
  const route = buildSimRoute({
    missionNodes: nodes, autoTakeoff: true, takeoffAlt: 10,
    endAction: 'rtl', home: HOME, rtlAlt: 50,
  });
  ok('มีช่วงบินขึ้น', route.some((n) => n.phase === 'takeoff'));
  ok('มีช่วงปล่อยของ', route.some((n) => n.phase === 'drop'));
  ok('จบที่พื้น', route[route.length - 1].alt === 0);
  ok('RTL ไต่ขึ้นถึง RTL_ALT', ofPhase(route, 'rtl')[0].alt === 50,
    String(ofPhase(route, 'rtl')[0].alt));
}

// ===========================================================================
head('11. ลำดับจุดจำลองของงานลาดตระเวน');
// ===========================================================================
{
  const line = [[18.791, 98.4283], [18.792, 98.4293], [18.793, 98.4303]];

  const flyBy = patrolSimNodes(line, { cruiseAlt: 40, loiterSec: 0 });
  ok('ไม่ตั้งลอยดู -> จุดเท่าจำนวนจุดตรวจ', flyBy.length === 3);
  ok('ทุกจุดอยู่ความสูงลาดตระเวน', flyBy.every((n) => n.alt === 40));
  ok('ไม่ตั้งลอยดู -> ไม่มีการหยุด', flyBy.every((n) => n.holdSec === 0));
  ok("ช่วงเป็น 'patrol'", flyBy.every((n) => n.phase === 'patrol'));

  const hold = patrolSimNodes(line, { cruiseAlt: 40, loiterSec: 20 });
  ok('ตั้งลอยดู -> ทุกจุดหยุดตามเวลาที่ตั้ง', hold.every((n) => n.holdSec === 20));

  // ความสูงว่าง -> ใช้ค่าปริยาย ไม่ใช่ 0 (0 = สั่งบินลงพื้น)
  const blank = patrolSimNodes(line, { cruiseAlt: '', loiterSec: '' });
  ok('ความสูงว่าง -> ไม่เป็น 0', blank.every((n) => n.alt > 0), blank.map((n) => n.alt).join(','));
  ok('ลอยดูว่าง -> ไม่เป็น NaN', blank.every((n) => Number.isFinite(n.holdSec)));

  ok('ไม่มีจุดตรวจ -> ลิสต์ว่าง', patrolSimNodes([], { cruiseAlt: 40 }).length === 0);
  ok('points เป็น null -> ลิสต์ว่าง', patrolSimNodes(null, { cruiseAlt: 40 }).length === 0);

  const route = buildSimRoute({
    missionNodes: hold, autoTakeoff: true, takeoffAlt: 10,
    endAction: 'path', returnPath: RET, returnAlt: 55,
    station: STATION, stationHoverAlt: 12, stationHoverSec: 5, home: HOME,
  });
  ok('ลำดับช่วงถูกต้อง',
    phasesOf(route).join(',') === 'takeoff,patrol,return,station,land',
    phasesOf(route).join(','));
  ok('จุดตรวจที่ต้องลอยดูไม่ถูกตัดทิ้ง',
    ofPhase(route, 'patrol').length === 3, String(ofPhase(route, 'patrol').length));
}

// ===========================================================================
head('12. ยังไม่ต่อบอร์ด (ไม่รู้ตำแหน่ง HOME) ก็ต้องจำลองได้ครบ');
// ===========================================================================
{
  /*
    บั๊กจริงที่เคยเกิด
    ---------------
    หน้าที่ส่ง missionNodes มา (ส่งของ · ลาดตระเวน) ไม่ได้ส่ง points มาด้วย
    ตัวสร้างจึงถอยไปใช้ pts[0] ซึ่งเป็น undefined  พอยังไม่ได้ต่อบอร์ด
    (home เป็น null) ก็ไม่มีจุดตั้งต้นเลย แล้ว add() ข้ามทั้งช่วงบินขึ้น
    และช่วงกลับฐานไปเงียบ ๆ

    ผลที่ผู้ใช้เห็น: กดจำลองแล้วโดรนโผล่กลางอากาศที่จุดแรก บินจนจบแล้ว
    ลอยค้างอยู่ตรงนั้น ไม่กลับสถานีเลย — ทั้งที่ตั้งเส้นทางกลับไว้แล้ว

    ตอนวางแผนการบินไม่เจอ เพราะหน้านั้นส่ง points มาด้วยเสมอ
  */
  const stops = [
    makeStop(18.791, 98.4283, { dropAlt: 4 }),
    makeStop(18.792, 98.4293, { dropAlt: 4 }),
  ];
  const line = [[18.791, 98.4283], [18.792, 98.4293]];

  const cases = [
    ['ส่งของ + RTL', {
      missionNodes: deliverySimNodes(stops, { cruiseAlt: 35 }), endAction: 'rtl',
    }],
    ['ส่งของ + กลับตามเส้นทาง', {
      missionNodes: deliverySimNodes(stops, { cruiseAlt: 35 }), endAction: 'path',
      returnPath: RET, returnAlt: 45, station: STATION, stationHoverAlt: 12,
    }],
    ['ลาดตระเวน + RTL', {
      missionNodes: patrolSimNodes(line, { cruiseAlt: 40 }), endAction: 'rtl',
    }],
    ['ลาดตระเวน + กลับตามเส้นทาง', {
      missionNodes: patrolSimNodes(line, { cruiseAlt: 40 }), endAction: 'path',
      returnPath: RET, returnAlt: 45, station: STATION, stationHoverAlt: 12,
    }],
  ];

  cases.forEach(([name, opts]) => {
    // home: null = ยังไม่ต่อบอร์ด ซึ่งเป็นสถานะปกติตอนนั่งวางแผน
    const r = buildSimRoute({ ...opts, autoTakeoff: true, takeoffAlt: 10, home: null });

    ok(`${name}: มีช่วงบินขึ้น`, ofPhase(r, 'takeoff').length > 0, phasesOf(r).join(','));
    ok(`${name}: เริ่มที่พื้น`, r[0].alt === 0, String(r[0].alt));
    ok(`${name}: ไต่ขึ้นถึงความสูงบินขึ้น`,
      ofPhase(r, 'takeoff').some((n) => n.alt === 10));
    ok(`${name}: จบที่พื้น`, r[r.length - 1].alt === 0, String(r[r.length - 1].alt));
    ok(`${name}: มีช่วงลงจอด`, ofPhase(r, 'land').length > 0);
    ok(`${name}: ไม่มีพิกัดพัง`,
      r.every((n) => Number.isFinite(n.lat) && Number.isFinite(n.lng)));
  });

  // โหมดกลับตามเส้นทาง ต้องลงที่ "สถานี" จริง ไม่ใช่ที่อื่น
  const pathCases = [
    ['ส่งของ', deliverySimNodes(stops, { cruiseAlt: 35 })],
    ['ลาดตระเวน', patrolSimNodes(line, { cruiseAlt: 40 })],
  ];
  pathCases.forEach(([name, nodes]) => {
    const r = buildSimRoute({
      missionNodes: nodes, autoTakeoff: true, takeoffAlt: 10,
      endAction: 'path', returnPath: RET, returnAlt: 45,
      station: STATION, stationHoverAlt: 12, stationHoverSec: 5, home: null,
    });
    const last = r[r.length - 1];
    ok(`${name}: ลงจอดที่พิกัดสถานี`,
      last.lat === STATION[0] && last.lng === STATION[1], `${last.lat},${last.lng}`);
    ok(`${name}: เดินตามเส้นทางกลับที่วาดไว้`,
      ofPhase(r, 'return').length === RET.length, String(ofPhase(r, 'return').length));
    ok(`${name}: ลอยรอเหนือสถานีก่อนลง`,
      ofPhase(r, 'station')[0].holdSec === 5, String(ofPhase(r, 'station')[0].holdSec));
  });

  /*
    ต่อบอร์ดแล้วต้องไต่ขึ้นที่ HOME จริง ไม่ใช่ที่จุดแรกของภารกิจ
    (จุดแรกเป็นแค่ค่าสำรองตอนยังไม่รู้ว่า HOME อยู่ไหน)
  */
  const withHome = buildSimRoute({
    missionNodes: patrolSimNodes(line, { cruiseAlt: 40 }),
    autoTakeoff: true, takeoffAlt: 10, endAction: 'rtl', home: HOME,
  });
  ok('รู้ตำแหน่ง HOME -> ไต่ขึ้นที่ HOME',
    withHome[0].lat === HOME[0] && withHome[0].lng === HOME[1]);
  ok('รู้ตำแหน่ง HOME -> RTL กลับไปลงที่ HOME',
    withHome[withHome.length - 1].lat === HOME[0]);
}

head('13. เฟรม AMSL — พื้นไม่ได้อยู่ที่ระดับน้ำทะเล');
{
  /*
    บั๊กที่กันไว้

    ของเดิมใส่ 0 เป็นระดับพื้นให้ทุกเฟรม พอผู้ใช้เลือก "จากระดับน้ำทะเล (AMSL)"
    ความสูงของแผนจะเป็นเลข AMSL (ถ้าพื้นสูง ~340 ม. ภารกิจ 30 ม.
    จึงเขียนเป็น 370) แต่ตัวจำลองยังเริ่มไต่จาก 0 แล้วร่วงกลับไป 0 ตอนจบ
    ผลคือ

      · หมุดอยู่ "ใต้ดิน" เกือบทั้งภารกิจ
      · ช่วงลงจอดกลายเป็นร่วง 370 เมตรที่ 0.5 ม./วิ = 12 นาที
        ทั้งที่ของจริงลงจาก 30 เมตรใช้ไม่ถึงนาที
  */
  const GROUND = 340;
  const amsl = buildSimRoute({
    points: PTS,
    altitudes: GROUND + 30,
    autoTakeoff: true,
    takeoffAlt: GROUND + 10,
    endAction: 'rtl',
    home: HOME,
    rtlAlt: 15,
    groundAlt: GROUND,
  });

  ok('เริ่มบินขึ้นจากระดับพื้น ไม่ใช่ระดับน้ำทะเล',
    amsl[0].alt === GROUND, `alt=${amsl[0].alt}`);
  ok('ไต่ขึ้นถึงความสูงบินขึ้นที่กรอกไว้ (AMSL)',
    amsl[1].alt === GROUND + 10, `alt=${amsl[1].alt}`);
  ok('แตะพื้นที่ระดับพื้น ไม่ใช่ 0',
    amsl[amsl.length - 1].alt === GROUND, `alt=${amsl[amsl.length - 1].alt}`);

  /*
    RTL_ALT นับจาก HOME เสมอ ไม่ว่าภารกิจใช้เฟรมไหน

    ถ้าเทียบ 15 กับ 370 ตรง ๆ ค่า 15 จะแพ้ทุกครั้ง แล้วตัวจำลองจะไม่แสดง
    การไต่ขึ้นก่อนกลับฐานเลย — ต้องบวกระดับพื้นก่อนเทียบ
  */
  const rtlNode = amsl.find((n) => n.phase === 'rtl');
  ok('RTL ไต่ขึ้นเทียบกับพื้น ไม่ใช่เทียบกับระดับน้ำทะเล',
    rtlNode && rtlNode.alt >= GROUND + 15, `alt=${rtlNode && rtlNode.alt}`);

  // ความสูงที่ "เหนือพื้น" ต้องออกมาเท่ากับแผนแบบ relative ทุกจุด
  const rel = buildSimRoute({
    points: PTS, altitudes: 30, autoTakeoff: true, takeoffAlt: 10,
    endAction: 'rtl', home: HOME, rtlAlt: 15, groundAlt: 0,
  });
  ok('จำนวนจุดเท่ากับแผนแบบ relative', amsl.length === rel.length,
    `${amsl.length} vs ${rel.length}`);
  ok('ความสูงเหนือพื้นตรงกับแผนแบบ relative ทุกจุด',
    amsl.every((n, i) => Math.abs((n.alt - GROUND) - rel[i].alt) < 1e-9),
    JSON.stringify(amsl.map((n, i) => [n.alt - GROUND, rel[i].alt])
      .filter(([a, b]) => Math.abs(a - b) > 1e-9)));

  // ---- simGroundAlt ----
  ok('simGroundAlt: relative -> 0', simGroundAlt('relative', 340) === 0);
  ok('simGroundAlt: terrain -> 0', simGroundAlt('terrain', 340) === 0);
  ok('simGroundAlt: absolute -> ความสูง HOME', simGroundAlt('absolute', 340) === 340);
  /*
    ยังไม่ต่อบอร์ด = ไม่รู้ความสูงพื้น ต้องถอยไป 0 ไม่ใช่ NaN

    ถ้าปล่อย NaN ออกไป Math.max() จะคืน NaN ให้ทุกจุด แล้ว Leaflet จะวาด
    เส้นทางไม่ได้เลย — จอว่างเปล่าโดยไม่มีอะไรบอกว่าเพราะอะไร
  */
  ok('simGroundAlt: absolute แต่ยังไม่รู้ความสูง HOME -> 0',
    simGroundAlt('absolute', null) === 0 && simGroundAlt('absolute', undefined) === 0
    && simGroundAlt('absolute', '') === 0);

  const guard = buildSimRoute({
    points: PTS, altitudes: 30, autoTakeoff: true, takeoffAlt: 10,
    endAction: 'rtl', home: HOME, groundAlt: NaN,
  });
  ok('groundAlt เป็น NaN ต้องถอยไป 0 ไม่ปล่อย NaN เข้าเส้นทาง',
    guard.length > 0 && guard.every((n) => Number.isFinite(n.alt)));
}




console.log(`\n${'='.repeat(74)}`);
console.log(`ผลรวม: ผ่าน ${pass} / ล้มเหลว ${fail}`);
console.log('='.repeat(74));
process.exit(fail ? 1 : 0);
