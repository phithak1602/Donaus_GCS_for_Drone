// ==========================================
// ทดสอบภารกิจส่งของ
// ==========================================
//
// สิ่งที่ต้องกันไว้ในไฟล์นี้
// ---------------------
// ภารกิจส่งของมีจุดที่ผิดแล้วเสียหายจริงหลายจุด และหลายจุด "ผิดแบบเงียบ ๆ"
// คือภารกิจอัปโหลดผ่าน โดรนบินครบ แต่ผลไม่ใช่อย่างที่ตั้งใจ
//
//   · ไม่มีช่วง "เข้าใกล้ที่ความสูงเดินทาง" -> โดรนบินเฉียงลงต่ำ ๆ ระหว่างจุด
//     ผ่านหลังคาบ้าน ต้นไม้ และสายไฟ
//   · ไม่มีช่วง "ไต่กลับขึ้น" หลังปล่อยของ -> เหมือนกัน แต่ขาออก
//   · โหมดลงจอดที่จุดส่งไม่มี TAKEOFF ตามหลัง -> ภารกิจจบที่พื้นตรงจุดแรก
//     แล้วของที่เหลือในลำไม่ได้ไปไหน
//   · ตะขอค้างเปิดหลังปล่อย -> ชิ้นถัดไปหลุดกลางอากาศ
//   · จุดที่ติ๊กว่าส่งแล้วยังอยู่ในภารกิจ -> บินไปส่งซ้ำที่เดิม
import {
  DELIVERY_DEFAULTS, RELEASE_MODES, buildDeliveryItems, checkDelivery,
  deliveryRoute, deliveryStopTime, deliverySummary, makeStop, optimizeStopOrder,
} from '../src/lib/delivery.js';
import { MAV_CMD, MAV_FRAME_GLOBAL, MAV_FRAME_GLOBAL_RELATIVE_ALT } from '../src/config.js';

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
console.log('  ภารกิจส่งของ: จุดส่ง · วิธีปล่อยของ · เวลาที่ใช้');
console.log('='.repeat(74));

const HOME = [18.7900, 98.4273];
const S1 = makeStop(18.7910, 98.4283, { label: 'บ้าน 42', dropAlt: 4, settleSec: 6 });
const S2 = makeStop(18.7920, 98.4293, { label: 'บ้าน 43', dropAlt: 5, settleSec: 4 });
const S3 = makeStop(18.7930, 98.4303, { dropAlt: 3, settleSec: 0 });

const BASE = {
  home: HOME,
  cruiseAlt: 35,
  autoTakeoff: true,
  takeoffAlt: 10,
  endAction: 'rtl',
};

// ===========================================================================
head('1. โครงสร้างพื้นฐาน');
// ===========================================================================
{
  const items = buildDeliveryItems([S1, S2], BASE);

  ok('รายการแรกเป็น HOME เฟรม GLOBAL',
    items[0].frame === MAV_FRAME_GLOBAL && items[0].current === 1);
  ok('HOME ใช้พิกัดที่ส่งเข้ามา',
    items[0].lat === HOME[0] && items[0].lng === HOME[1]);
  ok('รายการถัดจาก HOME คือ NAV_TAKEOFF',
    items[1].command === MAV_CMD.NAV_TAKEOFF, String(items[1].command));
  ok('TAKEOFF ใช้ความสูงบินขึ้นที่ตั้งไว้', items[1].alt === 10, String(items[1].alt));
  ok('รายการสุดท้ายเป็น RTL',
    items[items.length - 1].command === MAV_CMD.NAV_RETURN_TO_LAUNCH);
  ok('seq เรียงต่อเนื่องทุกรายการ',
    items.every((it, i) => it.seq === i), items.map((i) => i.seq).join(','));
  ok('ทุก waypoint ใช้เฟรม relative ตามค่าปริยาย',
    items.slice(1).every((it) => it.frame === MAV_FRAME_GLOBAL_RELATIVE_ALT));

  // ไม่มีจุดส่ง = ไม่ควรได้คำสั่งที่ทำให้ใบพัดหมุน
  const empty = buildDeliveryItems([], BASE);
  ok('ไม่มีจุดส่ง -> ได้แค่ HOME', empty.length === 1, String(empty.length));
  ok('ไม่มีจุดส่ง -> ไม่มี TAKEOFF',
    !empty.some((i) => i.command === MAV_CMD.NAV_TAKEOFF));

  const noTo = buildDeliveryItems([S1], { ...BASE, autoTakeoff: false });
  ok('ปิดบินขึ้นอัตโนมัติ -> ไม่มี NAV_TAKEOFF',
    !noTo.some((i) => i.command === MAV_CMD.NAV_TAKEOFF));

  const spd = buildDeliveryItems([S1], { ...BASE, missionSpeed: 6 });
  ok('กำหนดความเร็วภารกิจ -> มี DO_CHANGE_SPEED p2 = 6',
    spd.some((i) => i.command === MAV_CMD.DO_CHANGE_SPEED && i.p2 === 6));
}

// ===========================================================================
head('2. บล็อกการส่งหนึ่งจุด (โหมดเซอร์โว)');
// ===========================================================================
{
  const items = buildDeliveryItems([S1], {
    ...BASE, releaseMode: 'servo', servoChannel: 9,
    servoOpenPwm: 1900, servoShutPwm: 1100, afterSec: 3,
  });
  // ตัด HOME + TAKEOFF ออก แล้วดูเฉพาะบล็อกการส่ง (ก่อน RTL)
  const block = items.slice(2, -1);
  const cmds = block.map((i) => i.command);

  ok('บล็อกเรียงเป็น WP · LOITER · SERVO · LOITER · SERVO · WP',
    cmds.join(',') === [
      MAV_CMD.NAV_WAYPOINT, MAV_CMD.NAV_LOITER_TIME, MAV_CMD.DO_SET_SERVO,
      MAV_CMD.NAV_LOITER_TIME, MAV_CMD.DO_SET_SERVO, MAV_CMD.NAV_WAYPOINT,
    ].join(','), cmds.join(','));

  /*
    ช่วงเข้าใกล้ต้องอยู่ที่ความสูงเดินทาง ไม่ใช่ความสูงปล่อยของ

    นี่คือข้อที่พลาดแล้วเสียหายจริงที่สุด ถ้าจุดแรกของบล็อกอยู่ที่ 4 เมตร
    โดรนจะเริ่มไต่ลงตั้งแต่ออกจากจุดก่อนหน้า แล้วบินระยะไกลที่ความสูง 4 เมตร
    ผ่านทุกอย่างที่อยู่ระหว่างสองบ้าน
  */
  ok('ช่วงเข้าใกล้อยู่ที่ความสูงเดินทาง (35 ม.)', block[0].alt === 35, String(block[0].alt));
  ok('ช่วงเข้าใกล้อยู่ตรงพิกัดจุดส่ง',
    block[0].lat === S1.lat && block[0].lng === S1.lng);
  ok('ลอยรอให้นิ่งที่ความสูงปล่อยของ (4 ม.)', block[1].alt === 4, String(block[1].alt));
  ok('วินาทีลอยรออยู่ใน p1', block[1].p1 === 6, String(block[1].p1));
  ok('คำสั่งปล่อยใช้ช่องและ PWM ที่ตั้งไว้',
    block[2].p1 === 9 && block[2].p2 === 1900, `${block[2].p1}/${block[2].p2}`);
  ok('รอหลังปล่อยที่ความสูงปล่อยของเดิม',
    block[3].p1 === 3 && block[3].alt === 4, `${block[3].p1}/${block[3].alt}`);
  ok('หุบตะขอกลับหลังรอ (PWM 1100)', block[4].p2 === 1100, String(block[4].p2));
  ok('ไต่กลับขึ้นความสูงเดินทางก่อนไปต่อ', block[5].alt === 35, String(block[5].alt));

  // ตะขอค้างเปิดหมายถึงชิ้นถัดไปหลุดกลางอากาศ
  const opens = items.filter((i) => i.command === MAV_CMD.DO_SET_SERVO && i.p2 === 1900);
  const shuts = items.filter((i) => i.command === MAV_CMD.DO_SET_SERVO && i.p2 === 1100);
  ok('คำสั่งเปิดกับหุบตะขอมีจำนวนเท่ากัน',
    opens.length === shuts.length, `เปิด ${opens.length} หุบ ${shuts.length}`);

  // ลอยรอ 0 วินาที = เข้าจุดแล้วปล่อยเลย ต้องเป็น waypoint ไม่ใช่ LOITER 0
  const noSettle = buildDeliveryItems([S3], { ...BASE, releaseMode: 'servo', afterSec: 0 });
  const nsBlock = noSettle.slice(2, -1);
  ok('ลอยรอ 0 วิ -> ใช้ NAV_WAYPOINT แทน LOITER_TIME',
    !nsBlock.some((i) => i.command === MAV_CMD.NAV_LOITER_TIME), nsBlock.map((i) => i.command).join(','));
  ok('ลอยรอ 0 วิ -> ยังลดระดับลงไปที่ความสูงปล่อยของ',
    nsBlock[1].alt === 3, String(nsBlock[1].alt));
}

// ===========================================================================
head('3. โหมดปล่อยของแบบอื่น');
// ===========================================================================
{
  const grip = buildDeliveryItems([S1], { ...BASE, releaseMode: 'gripper', gripperId: 2 });
  const g = grip.find((i) => i.command === MAV_CMD.DO_GRIPPER);
  ok('โหมดกริปเปอร์ใช้ DO_GRIPPER', !!g);
  ok('DO_GRIPPER p1 = หมายเลข · p2 = 0 (ปล่อย)',
    g && g.p1 === 2 && g.p2 === 0, g ? `${g.p1}/${g.p2}` : '-');
  ok('โหมดกริปเปอร์ไม่ใช้ DO_SET_SERVO',
    !grip.some((i) => i.command === MAV_CMD.DO_SET_SERVO));

  const place = buildDeliveryItems([S1], { ...BASE, releaseMode: 'place', placeMaxDescentM: 8 });
  const p = place.find((i) => i.command === MAV_CMD.NAV_PAYLOAD_PLACE);
  ok('โหมดวางแตะพื้นใช้ NAV_PAYLOAD_PLACE', !!p);
  ok('PAYLOAD_PLACE p1 = ระยะลดระดับสูงสุด', p && p.p1 === 8, p ? String(p.p1) : '-');
  ok('PAYLOAD_PLACE อยู่ตรงพิกัดจุดส่ง', p && p.lat === S1.lat && p.lng === S1.lng);
  /*
    โหมดนี้ไม่ต้องลดระดับลงไปที่ dropAlt เอง เพราะคำสั่งลดระดับให้เอง
    ถ้าลดลงไปก่อนแล้วสั่ง PAYLOAD_PLACE อีก จะลดลงไปอีกจาก dropAlt ที่ต่ำอยู่แล้ว
  */
  ok('โหมดวางแตะพื้นไม่ลดระดับลงไป dropAlt เอง',
    !place.some((i) => i.alt === S1.dropAlt), place.map((i) => i.alt).join(','));

  const manual = buildDeliveryItems([S1], { ...BASE, releaseMode: 'manual' });
  ok('โหมดให้คนหยิบเองไม่ส่งคำสั่งปล่อยใด ๆ',
    !manual.some((i) => i.command === MAV_CMD.DO_SET_SERVO
      || i.command === MAV_CMD.DO_GRIPPER
      || i.command === MAV_CMD.NAV_PAYLOAD_PLACE));
  ok('โหมดให้คนหยิบเองยังลดระดับลงมาและลอยรอ',
    manual.some((i) => i.command === MAV_CMD.NAV_LOITER_TIME && i.alt === 4));

  /*
    โหมดลงจอดที่จุดส่ง: ต้องมี TAKEOFF ตามหลัง LAND ทุกครั้ง

    ถ้าไม่มี ภารกิจจบอยู่ที่พื้นตรงจุดส่งแรก โดรนจะไม่ไปจุดที่เหลือเลย
    และของที่บรรทุกไว้สำหรับบ้านอื่นยังอยู่ในลำ
  */
  const land = buildDeliveryItems([S1, S2], { ...BASE, releaseMode: 'land', landWaitSec: 15 });
  const lands = land.filter((i) => i.command === MAV_CMD.NAV_LAND);
  ok('โหมดลงจอดมี LAND ครบทุกจุดส่ง', lands.length === 2, String(lands.length));
  ok('LAND อยู่ตรงพิกัดจุดส่ง',
    lands[0].lat === S1.lat && lands[1].lat === S2.lat);
  lands.forEach((l, i) => {
    const after = land.slice(land.indexOf(l) + 1);
    const nextTakeoff = after.findIndex((x) => x.command === MAV_CMD.NAV_TAKEOFF);
    const nextLand = after.findIndex((x) => x.command === MAV_CMD.NAV_LAND);
    ok(`LAND จุดที่ ${i + 1} มี TAKEOFF ตามหลังก่อนจะเจอ LAND ถัดไป`,
      nextTakeoff >= 0 && (nextLand < 0 || nextTakeoff < nextLand));
  });
  ok('โหมดลงจอดมีเวลารอที่พื้น (LOITER_TIME alt 0)',
    land.some((i) => i.command === MAV_CMD.NAV_LOITER_TIME && i.p1 === 15 && i.alt === 0));
  ok('TAKEOFF หลังลงจอดไต่กลับความสูงเดินทาง',
    land.filter((i) => i.command === MAV_CMD.NAV_TAKEOFF).slice(1).every((i) => i.alt === 35));
}

// ===========================================================================
head('4. จุดที่ส่งแล้วต้องไม่อยู่ในภารกิจ');
// ===========================================================================
{
  const done = { ...S2, done: true };
  const items = buildDeliveryItems([S1, done, S3], BASE);
  const wps = items.filter((i) => i.command === MAV_CMD.NAV_WAYPOINT && i.seq > 0);

  ok('ไม่มีพิกัดของจุดที่ส่งแล้วในภารกิจ',
    !wps.some((i) => Math.abs(i.lat - done.lat) < 1e-9 && Math.abs(i.lng - done.lng) < 1e-9));
  ok('จุดที่ยังไม่ส่งยังอยู่ครบ',
    wps.some((i) => Math.abs(i.lat - S1.lat) < 1e-9)
    && wps.some((i) => Math.abs(i.lat - S3.lat) < 1e-9));

  const sum = deliverySummary([S1, done, S3], { home: HOME });
  ok('สรุปนับจุดที่ต้องส่งไม่รวมจุดที่ส่งแล้ว', sum.stops === 2, String(sum.stops));
  ok('สรุปนับจำนวนที่ส่งแล้วแยกไว้', sum.delivered === 1, String(sum.delivered));

  const allDone = buildDeliveryItems([{ ...S1, done: true }], BASE);
  ok('ทุกจุดส่งแล้ว -> ได้แค่ HOME (ไม่สั่งให้บินขึ้นเปล่า ๆ)',
    allDone.length === 1, String(allDone.length));
}

// ===========================================================================
head('5. จบภารกิจด้วยเส้นทางกลับฐาน + ลงที่สถานี');
// ===========================================================================
{
  const RET = [[18.7935, 98.4298], [18.7915, 98.4278]];
  const STATION = [18.7905, 98.4278];
  const items = buildDeliveryItems([S1, S2], {
    ...BASE,
    endAction: 'path',
    returnPath: RET,
    returnAlt: 50,
    station: STATION,
    stationHoverAlt: 12,
    stationHoverSec: 5,
  });

  const tail = items.slice(-4);
  ok('ท้ายภารกิจเรียงเป็น WP · WP · LOITER · LAND',
    tail.map((i) => i.command).join(',') === [
      MAV_CMD.NAV_WAYPOINT, MAV_CMD.NAV_WAYPOINT,
      MAV_CMD.NAV_LOITER_TIME, MAV_CMD.NAV_LAND,
    ].join(','), tail.map((i) => i.command).join(','));
  ok('จุดขากลับใช้ความสูงขากลับ (50 ม.)',
    tail[0].alt === 50 && tail[1].alt === 50);
  ok('ลอยรอเหนือสถานีที่ 12 ม. เป็นเวลา 5 วิ',
    tail[2].alt === 12 && tail[2].p1 === 5);
  ok('LAND ที่พิกัดสถานี',
    tail[3].lat === STATION[0] && tail[3].lng === STATION[1]);
  ok('ไม่มี RTL ปนมา',
    !items.some((i) => i.command === MAV_CMD.NAV_RETURN_TO_LAUNCH));

  // ไม่ปักสถานี = ถอยไป RTL ดีกว่าค้างลอยจนแบตหมด
  const noStation = buildDeliveryItems([S1], {
    ...BASE, endAction: 'path', returnPath: RET, station: null,
  });
  ok('ไม่ปักสถานี -> ปิดท้ายด้วย RTL',
    noStation[noStation.length - 1].command === MAV_CMD.NAV_RETURN_TO_LAUNCH);

  const landEnd = buildDeliveryItems([S1, S2], { ...BASE, endAction: 'land' });
  const lastItem = landEnd[landEnd.length - 1];
  ok("endAction 'land' -> LAND ที่จุดส่งสุดท้าย",
    lastItem.command === MAV_CMD.NAV_LAND
    && Math.abs(lastItem.lat - S2.lat) < 1e-9, String(lastItem.lat));

  const hold = buildDeliveryItems([S1], { ...BASE, endAction: 'hold' });
  ok("endAction 'hold' -> ไม่มีคำสั่งปิดท้าย",
    !hold.some((i) => i.command === MAV_CMD.NAV_RETURN_TO_LAUNCH
      || i.command === MAV_CMD.NAV_LAND));
}

// ===========================================================================
head('6. เส้นทางที่โดรนบินจริง');
// ===========================================================================
{
  const route = deliveryRoute([S1, S2], { home: HOME, endAction: 'rtl' });
  ok('เส้นทางเริ่มที่ฐาน', route[0][0] === HOME[0] && route[0][1] === HOME[1]);
  ok('เส้นทางจบที่ฐานเมื่อใช้ RTL',
    route[route.length - 1][0] === HOME[0], String(route[route.length - 1][0]));
  ok('เส้นทางมี ฐาน + 2 จุดส่ง + กลับฐาน = 4 จุด', route.length === 4, String(route.length));

  const STATION = [18.7905, 98.4278];
  const rp = deliveryRoute([S1], {
    home: HOME, endAction: 'path', returnPath: [[18.792, 98.4283]], station: STATION,
  });
  ok('โหมดกลับตามเส้นทาง -> เส้นทางจบที่สถานี',
    rp[rp.length - 1][0] === STATION[0], String(rp[rp.length - 1][0]));

  const noHome = deliveryRoute([S1, S2], { home: null, endAction: 'rtl' });
  ok('ไม่รู้ตำแหน่งฐาน -> เส้นทางมีแค่จุดส่ง ไม่พังและไม่มีจุด (0,0)',
    noHome.length === 2 && !noHome.some((p) => p[0] === 0), String(noHome.length));

  const sum = deliverySummary([S1, S2], { home: HOME, endAction: 'rtl' });
  ok('ระยะทางรวมเป็นค่าบวกที่สมเหตุสมผล',
    sum.distance > 200 && sum.distance < 2000, sum.distance.toFixed(0));
  ok('ช่วงที่ยาวสุดไม่เกินระยะทางรวม', sum.longestLeg <= sum.distance);
  ok('น้ำหนักรวมเป็น 0 เมื่อไม่ได้กรอก', sum.totalWeight === 0);

  const withW = deliverySummary(
    [{ ...S1, weightKg: 1.5 }, { ...S2, weightKg: '2' }], { home: HOME }
  );
  ok('น้ำหนักรวมบวกถูกทั้งตัวเลขและสตริง',
    Math.abs(withW.totalWeight - 3.5) < 1e-9, String(withW.totalWeight));
}

// ===========================================================================
head('7. จัดลำดับจุดส่งให้สั้นลง');
// ===========================================================================
{
  // เรียงสลับไปมาโดยเจตนา: ใกล้ · ไกล · ใกล้กลาง
  const far = makeStop(18.8100, 98.4473);
  const near = makeStop(18.7905, 98.4278);
  const mid = makeStop(18.7950, 98.4323);

  const before = deliverySummary([far, near, mid], { home: HOME });
  const sorted = optimizeStopOrder([far, near, mid], HOME);
  const after = deliverySummary(sorted, { home: HOME });

  console.log(`     ก่อนจัด ${before.distance.toFixed(0)} ม. · หลังจัด ${after.distance.toFixed(0)} ม.`);
  ok('จัดลำดับแล้วระยะทางไม่เพิ่มขึ้น', after.distance <= before.distance + 1e-6,
    `${after.distance.toFixed(0)} vs ${before.distance.toFixed(0)}`);
  ok('จัดลำดับแล้วจุดไม่หายไป', sorted.length === 3, String(sorted.length));
  ok('จุดแรกหลังจัดคือจุดที่ใกล้ฐานที่สุด', sorted[0].id === near.id);
  ok('จุดเดิมทุกจุดยังอยู่ครบ',
    [far, near, mid].every((s) => sorted.some((x) => x.id === s.id)));

  // น้อยกว่าสามจุดไม่มีอะไรให้จัด — ต้องคืนลำดับเดิมไม่ใช่สลับมั่ว
  const two = optimizeStopOrder([far, near], HOME);
  ok('สองจุดคืนลำดับเดิม', two[0].id === far.id && two[1].id === near.id);
  ok('ลิสต์ว่างไม่พัง', optimizeStopOrder([], HOME).length === 0);
}

// ===========================================================================
head('8. ด่านตรวจก่อนบิน');
// ===========================================================================
{
  const empty = checkDelivery([], { cruiseAlt: 35 });
  ok('ไม่มีจุดส่ง -> เป็น error ไม่ใช่แค่คำเตือน',
    empty.errors.length > 0 && !empty.ok);

  const good = checkDelivery([S1, S2], { ...BASE, releaseMode: 'servo', servoOpenPwm: 1900, servoShutPwm: 1100 });
  ok('ภารกิจปกติผ่านด่าน (ไม่มี error)', good.ok, good.errors.join(' | '));

  /*
    ความสูงปล่อยของสูงกว่าความสูงเดินทาง = โดรนต้อง "ไต่ขึ้นเพื่อลง"
    ซึ่งไม่ใช่สิ่งที่ใครตั้งใจ และมักเกิดจากกรอกสองช่องสลับกัน
  */
  const tooHigh = checkDelivery([{ ...S1, dropAlt: 50 }], { ...BASE, cruiseAlt: 35 });
  ok('ความสูงปล่อยสูงกว่าความสูงเดินทาง -> error', tooHigh.errors.length > 0 && !tooHigh.ok);

  const lowDrop = checkDelivery([{ ...S1, dropAlt: 1 }], { ...BASE }, { minAlt: 3 });
  ok('ปล่อยของต่ำกว่าเกณฑ์ปลอดภัย -> คำเตือน (ไม่ห้าม เพราะงานส่งของต้องต่ำ)',
    lowDrop.warnings.length > 0 && lowDrop.ok);

  const highDrop = checkDelivery([{ ...S1, dropAlt: 20 }], { ...BASE, cruiseAlt: 35, releaseMode: 'servo' });
  ok('ปล่อยจาก 20 ม. -> เตือนว่าเป็นการทิ้งของ ไม่ใช่ส่งของ',
    highDrop.warnings.some((w) => w.includes('ตกอิสระ')), highDrop.warnings.join(' | '));

  // คลิกซ้ำที่เดิมเป็นความผิดพลาดที่เกิดบ่อยและมองไม่ออกบนแผนที่
  const dup = checkDelivery(
    [S1, makeStop(S1.lat + 0.000005, S1.lng)], { ...BASE }
  );
  ok('จุดสองจุดซ้อนกัน -> เตือนว่าน่าจะคลิกซ้ำ',
    dup.warnings.some((w) => w.includes('คลิกซ้ำ')), dup.warnings.join(' | '));

  const badPwm = checkDelivery([S1], { ...BASE, releaseMode: 'servo', servoOpenPwm: 5000, servoShutPwm: 1100 });
  ok('PWM นอกช่วง 800-2200 -> error', badPwm.errors.length > 0 && !badPwm.ok);

  const samePwm = checkDelivery([S1], { ...BASE, releaseMode: 'servo', servoOpenPwm: 1500, servoShutPwm: 1550 });
  ok('PWM เปิดกับหุบต่างกันน้อยเกินไป -> คำเตือน',
    samePwm.warnings.some((w) => w.includes('PWM')), samePwm.warnings.join(' | '));

  const far = checkDelivery(
    [makeStop(18.9000, 98.5373)], { ...BASE }, { maxRangeM: 2000 }
  );
  ok('จุดส่งไกลเกินระยะวิทยุ -> คำเตือน',
    far.warnings.some((w) => w.includes('ห่างจากฐาน')), far.warnings.join(' | '));

  const placeWarn = checkDelivery([S1], { ...BASE, releaseMode: 'place' });
  ok('โหมดวางแตะพื้น -> เตือนเรื่อง GRIP_ENABLE',
    placeWarn.warnings.some((w) => w.includes('GRIP_ENABLE')));
  const landWarn = checkDelivery([S1], { ...BASE, releaseMode: 'land' });
  ok('โหมดลงจอด -> เตือนเรื่องพื้นราบและเวลาที่ใช้',
    landWarn.warnings.length > 0);
}

// ===========================================================================
head('9. เวลาที่ใช้ "ที่จุดส่ง"');
// ===========================================================================
{
  const prof = { cruiseSpeed: 5, climbSpeed: 2.5, descentSpeed: 1.5, landSpeed: 0.5 };

  const servo = deliveryStopTime([S1, S2], {
    cruiseAlt: 35, releaseMode: 'servo', afterSec: 3,
  }, prof);
  ok('เวลาที่จุดส่งเป็นค่าบวก', servo > 0, servo.toFixed(1));

  // ลอยรอ 6 + 4 = 10 วิ และรอหลังปล่อยอีกจุดละ 3 = 6 วิ รวมอย่างน้อย 16 วิ
  ok('รวมเวลาลอยรอและเวลารอหลังปล่อยครบ', servo >= 16, servo.toFixed(1));

  /*
    โหมดลงจอดต้องกินเวลามากกว่าโหมดเซอร์โวอย่างชัดเจน

    เพราะช่วงลงจอดใช้ LAND_SPEED (0.5 ม./วิ) ซึ่งช้ากว่าการร่วงปกติสามเท่า
    และต้องลงมาจากความสูงเดินทางทั้งก้อน ไม่ใช่ลงมาแค่ถึงความสูงปล่อย
    นี่คือเหตุผลที่ต้องเตือนผู้ใช้เมื่อเลือกโหมดนี้
  */
  const land = deliveryStopTime([S1, S2], {
    cruiseAlt: 35, releaseMode: 'land', landWaitSec: 10,
  }, prof);
  console.log(`     เซอร์โว ${servo.toFixed(0)} วิ · ลงจอดที่จุดส่ง ${land.toFixed(0)} วิ`);
  ok('โหมดลงจอดกินเวลามากกว่าโหมดเซอร์โวชัดเจน', land > servo * 2,
    `${land.toFixed(0)} vs ${servo.toFixed(0)}`);

  const none = deliveryStopTime([], { cruiseAlt: 35 }, prof);
  ok('ไม่มีจุดส่ง -> เวลาเป็น 0', none === 0, String(none));

  const doneOnly = deliveryStopTime([{ ...S1, done: true }], { cruiseAlt: 35 }, prof);
  ok('จุดที่ส่งแล้วไม่ถูกนับเวลา', doneOnly === 0, String(doneOnly));

  // ไม่มีโปรไฟล์จากบอร์ด ต้องใช้ค่าสำรองได้ ไม่ใช่ได้ NaN
  const noProf = deliveryStopTime([S1], { cruiseAlt: 35, releaseMode: 'servo' }, {});
  ok('ไม่มีโปรไฟล์จากบอร์ด -> ยังได้ตัวเลขจริง ไม่ใช่ NaN',
    Number.isFinite(noProf) && noProf > 0, String(noProf));
}

// ===========================================================================
head('10. ค่าที่กรอกผิดรูปแบบต้องไม่กลายเป็น NaN ในภารกิจ');
// ===========================================================================
{
  /*
    ช่องกรอกของ React คืนค่าเป็นสตริงเสมอ และเป็นสตริงว่างตอนผู้ใช้ลบตัวเลขทิ้ง
    ถ้าปล่อยให้ '' หลุดเข้าไปเป็นความสูง จะได้ alt = NaN ซึ่งฝั่ง backend
    แปลงเป็น 0 = ระดับพื้นดิน แล้วโดรนจะบินลงไปชนพื้นตรงจุดนั้น
  */
  const items = buildDeliveryItems(
    [makeStop(18.791, 98.4283, { dropAlt: '', settleSec: '' })],
    { ...BASE, cruiseAlt: '', takeoffAlt: '', afterSec: '', releaseMode: 'servo' }
  );
  ok('ไม่มี alt ที่เป็น NaN',
    items.every((i) => Number.isFinite(i.alt)), items.map((i) => i.alt).join(','));
  ok('ไม่มี p1/p2 ที่เป็น NaN',
    items.every((i) => Number.isFinite(i.p1) && Number.isFinite(i.p2)));
  ok('ไม่มี lat/lng ที่เป็น NaN',
    items.every((i) => Number.isFinite(i.lat) && Number.isFinite(i.lng)));
  ok('ความสูงเดินทางว่าง -> ใช้ค่าปริยายแทน',
    items.slice(2).some((i) => i.alt === DELIVERY_DEFAULTS.cruiseAlt),
    items.map((i) => i.alt).join(','));

  const junk = buildDeliveryItems(
    [makeStop(18.791, 98.4283, { dropAlt: 'abc' })],
    { ...BASE, releaseMode: 'servo', servoChannel: 'x', servoOpenPwm: null }
  );
  ok('ค่าที่กรอกเป็นตัวอักษร -> ยังได้ภารกิจที่ตัวเลขครบ',
    junk.every((i) => Number.isFinite(i.alt) && Number.isFinite(i.p1) && Number.isFinite(i.p2)));

  ok('รหัสวิธีปล่อยของทุกตัวมีใน RELEASE_MODES',
    ['servo', 'gripper', 'place', 'land', 'manual']
      .every((id) => RELEASE_MODES.some((m) => m.id === id)));

  // รหัสที่ไม่รู้จักต้องไม่ทำให้ได้ภารกิจที่ไม่มีคำสั่งปล่อยแบบเงียบ ๆ
  // (มันจะทำตัวเหมือนโหมด manual ซึ่งยังปลอดภัย ไม่ใช่พัง)
  const unknown = buildDeliveryItems([S1], { ...BASE, releaseMode: 'ไม่มีจริง' });
  ok('รหัสโหมดที่ไม่รู้จัก -> ยังได้ภารกิจที่บินได้ (เหมือนโหมดลอยรอ)',
    unknown.length > 2 && unknown.every((i) => Number.isFinite(i.alt)));
}

console.log(`\n${'='.repeat(74)}`);
console.log(`ผลรวม: ผ่าน ${pass} / ล้มเหลว ${fail}`);
console.log('='.repeat(74));
process.exit(fail ? 1 : 0);
