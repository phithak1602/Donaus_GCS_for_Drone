// ==========================================================================
// ทดสอบภารกิจลาดตระเวน
// ==========================================================================
//
// สิ่งที่ต้องกันไว้
// --------------
// ส่วนที่เปราะที่สุดของหน้านี้คือ "เวลา" ไม่ใช่เส้นทาง
//
//   · ช่วงเวลาข้ามเที่ยงคืน (22:00-06:00) ซึ่งเป็นกรณีปกติของลาดตระเวนกลางคืน
//     การคิดแบบ เริ่ม <= t <= จบ ตรง ๆ จะให้คำตอบผิดทันที
//   · "รอบต่อไป" ต้องข้ามไปวันพรุ่งนี้ได้เมื่อวันนี้หมดรอบแล้ว
//   · ตารางที่ตั้งแล้วทำจริงไม่ได้ (รอบถี่กว่าเวลาบินหนึ่งรอบ) ต้องจับได้
//     ตั้งแต่ตอนตั้ง ไม่ใช่ไปเจอตอนรอบที่สองออกไม่ได้
import {
  PATROL_DEFAULTS, buildPatrolItems, checkPatrolSchedule, formatHm, inWindow,
  nextPatrolAt, parseHm, patrolRunTimes, patrolSchedule, windowMinutes,
} from '../src/lib/patrol.js';
import { MAV_CMD, MAV_FRAME_GLOBAL } from '../src/config.js';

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
console.log('  ภารกิจลาดตระเวน: ตารางเวลา · เส้นทาง · การส่งขึ้นบอร์ด');
console.log('='.repeat(74));

const H = (h, m = 0) => h * 60 + m;
/** วันที่สมมติ: 12 ก.ย. 2026 เวลาตามที่ระบุ */
const at = (h, m = 0) => new Date(2026, 8, 12, h, m, 0, 0);

// ===========================================================================
head('1. อ่านและเขียนเวลา');
// ===========================================================================
{
  ok('อ่าน 06:00', parseHm('06:00') === 360, String(parseHm('06:00')));
  ok('อ่าน 6:05 (ชั่วโมงหลักเดียว)', parseHm('6:05') === 365);
  ok('อ่าน 00:00', parseHm('00:00') === 0);
  ok('อ่าน 23:59', parseHm('23:59') === 1439);
  ok('เว้นวรรคหน้าหลังได้', parseHm(' 08:30 ') === 510);

  // ค่าพังต้องคืน null ไม่ใช่ NaN — ถ้าปล่อย NaN ไป ตารางทั้งหน้าจะเงียบแล้วว่าง
  [null, undefined, '', 'abc', '25:00', '12:60', '12', '12:5', '-1:00', 123]
    .forEach((v) => ok(`ค่าพัง ${JSON.stringify(v)} -> null`, parseHm(v) === null, String(parseHm(v))));

  ok('เขียน 360 -> 06:00', formatHm(360) === '06:00', formatHm(360));
  ok('เขียน 0 -> 00:00', formatHm(0) === '00:00');
  ok('เขียนเกินหนึ่งวันแล้ววนกลับ', formatHm(1440 + 90) === '01:30', formatHm(1530));
  ok('เขียนค่าติดลบแล้ววนกลับ', formatHm(-60) === '23:00', formatHm(-60));
}

// ===========================================================================
head('2. ช่วงเวลาทำงาน — รวมกรณีข้ามเที่ยงคืน');
// ===========================================================================
{
  ok('06:00-18:00 = 12 ชม.', windowMinutes(H(6), H(18)) === 720);
  ok('22:00-06:00 ข้ามเที่ยงคืน = 8 ชม.', windowMinutes(H(22), H(6)) === 480,
    String(windowMinutes(H(22), H(6))));
  // เริ่มเท่ากับจบ = ทั้งวัน ไม่ใช่ 0 — คนตั้ง 00:00-00:00 ตั้งใจให้บินตลอด
  ok('เริ่มเท่าจบ = ทั้งวัน', windowMinutes(H(0), H(0)) === 1440);

  ok('เที่ยงอยู่ในช่วง 06:00-18:00', inWindow(H(12), H(6), H(18)));
  ok('ตีห้าไม่อยู่ในช่วง 06:00-18:00', !inWindow(H(5), H(6), H(18)));
  ok('เวลาจบพอดีถือว่าพ้นช่วงแล้ว', !inWindow(H(18), H(6), H(18)));

  // ข้ามเที่ยงคืน — จุดที่คิดแบบตรง ๆ แล้วผิด
  ok('เที่ยงคืนอยู่ในช่วง 22:00-06:00', inWindow(H(0), H(22), H(6)));
  ok('ตีสามอยู่ในช่วง 22:00-06:00', inWindow(H(3), H(22), H(6)));
  ok('สี่ทุ่มอยู่ในช่วง 22:00-06:00', inWindow(H(22), H(22), H(6)));
  ok('เที่ยงไม่อยู่ในช่วง 22:00-06:00', !inWindow(H(12), H(22), H(6)));
  ok('หกโมงเช้าพ้นช่วง 22:00-06:00 แล้ว', !inWindow(H(6), H(22), H(6)));
}

// ===========================================================================
head('3. เวลาที่จะออกลาดตระเวนในหนึ่งวัน');
// ===========================================================================
{
  const day = patrolRunTimes(H(6), H(18), 60);
  ok('06:00-18:00 ทุกชั่วโมง = 12 รอบ', day.length === 12, String(day.length));
  ok('รอบแรกคือเวลาเริ่ม', day[0] === H(6));
  ok('รอบสุดท้ายคือ 17:00 ไม่ใช่ 18:00', day[day.length - 1] === H(17), formatHm(day[day.length - 1]));

  const night = patrolRunTimes(H(22), H(6), 120);
  ok('22:00-06:00 ทุก 2 ชม. = 4 รอบ', night.length === 4, String(night.length));
  ok('ลำดับข้ามเที่ยงคืนถูกต้อง',
    night.map(formatHm).join(',') === '22:00,00:00,02:00,04:00', night.map(formatHm).join(','));

  ok('ระยะห่าง 0 -> ไม่มีรอบ', patrolRunTimes(H(6), H(18), 0).length === 0);
  ok('ระยะห่างติดลบ -> ไม่มีรอบ', patrolRunTimes(H(6), H(18), -5).length === 0);
  ok('เวลาไม่ถูกต้อง -> ไม่มีรอบ', patrolRunTimes(null, H(18), 60).length === 0);

  // ช่วงสั้นกว่าระยะห่าง = ได้รอบเดียว (ตอนเริ่ม) ไม่ใช่ศูนย์รอบ
  ok('ช่วง 30 นาที ทุก 60 นาที = 1 รอบ', patrolRunTimes(H(6), H(6, 30), 60).length === 1);

  // กันลูปยาวเกินเหตุ
  ok('ทุก 1 นาทีทั้งวัน ถูกจำกัดจำนวนรอบ',
    patrolRunTimes(H(0), H(0), 1).length <= 500, String(patrolRunTimes(H(0), H(0), 1).length));
}

// ===========================================================================
head('4. รอบต่อไปออกกี่โมง');
// ===========================================================================
{
  const sched = [H(6), H(18), 60];

  const a = nextPatrolAt(at(7, 30), ...sched);
  ok('7:30 -> รอบต่อไป 08:00', formatHm(a.at.getHours() * 60 + a.at.getMinutes()) === '08:00',
    a.at.toTimeString().slice(0, 5));
  ok('บอกว่าอีกกี่นาที', Math.round(a.minutesAway) === 30, String(a.minutesAway));

  const b = nextPatrolAt(at(6, 0), ...sched);
  ok('ตรงเวลาพอดี -> ถือว่าถึงรอบแล้ว (0 นาที)', Math.round(b.minutesAway) === 0, String(b.minutesAway));

  /*
    หมดรอบของวันนี้แล้ว -> ต้องข้ามไปรอบแรกของพรุ่งนี้
    ถ้าคืน null หน้าจอจะว่างเปล่าทั้งคืน ทั้งที่พรุ่งนี้เช้ายังมีรอบอยู่
  */
  const c = nextPatrolAt(at(20, 0), ...sched);
  ok('สองทุ่ม -> รอบต่อไปคือ 06:00 ของพรุ่งนี้',
    c.at.getHours() === 6 && c.at.getDate() === 13, c.at.toString().slice(0, 24));
  ok('นับถอยหลังข้ามวันถูกต้อง (10 ชม.)', Math.round(c.minutesAway) === 600, String(c.minutesAway));

  // ตารางกลางคืน — เคสที่การเรียงตามตัวเลขจะให้คำตอบผิด
  const nightSched = [H(22), H(6), 120];
  const d = nextPatrolAt(at(23, 0), ...nightSched);
  ok('23:00 ตารางกลางคืน -> รอบต่อไป 00:00 ของพรุ่งนี้',
    d.at.getHours() === 0 && d.at.getDate() === 13, d.at.toString().slice(0, 24));

  const e = nextPatrolAt(at(1, 0), ...nightSched);
  ok('ตีหนึ่ง -> รอบต่อไป 02:00 วันเดียวกัน',
    e.at.getHours() === 2 && e.at.getDate() === 12, e.at.toString().slice(0, 24));

  ok('ตารางใช้ไม่ได้ -> คืน null', nextPatrolAt(at(12), H(6), H(18), 0) === null);
}

// ===========================================================================
head('5. สรุปตารางและด่านตรวจ');
// ===========================================================================
{
  const s = patrolSchedule({ startTime: '06:00', endTime: '18:00', intervalMin: 60 }, 600);
  ok('ตารางใช้ได้', s.valid);
  ok('วันละ 12 รอบ', s.runsPerDay === 12);
  ok('ช่วงทำงาน 720 นาที', s.windowMin === 720);
  ok('ว่างระหว่างรอบ 50 นาที (60 - 10)', Math.round(s.gapMin) === 50, String(s.gapMin));
  ok('สัดส่วนอยู่บนฟ้า = 12×10/720 = 17%', s.dutyPercent === 17, String(s.dutyPercent));

  const bad = checkPatrolSchedule({ startTime: 'xx', endTime: '18:00', intervalMin: 60 });
  ok('เวลาผิดรูปแบบ -> error', !bad.ok && bad.errors.length > 0);

  /*
    รอบถี่กว่าเวลาบินหนึ่งรอบ = ตารางไล่ตามตัวเองไม่ทันตั้งแต่รอบที่สอง
    ต้องเป็น error ไม่ใช่คำเตือน เพราะมันทำจริงไม่ได้ ไม่ใช่แค่ไม่ควรทำ
  */
  const tight = checkPatrolSchedule({ startTime: '06:00', endTime: '18:00', intervalMin: 10 }, 900);
  ok('บินรอบละ 15 นาที แต่ตั้งทุก 10 นาที -> error',
    !tight.ok && tight.errors.some((e) => e.includes('รอบถัดไป')), tight.errors.join(' | '));

  const snug = checkPatrolSchedule({ startTime: '06:00', endTime: '18:00', intervalMin: 20 }, 900);
  ok('เหลือเวลาระหว่างรอบ 5 นาที -> เตือนเรื่องเปลี่ยนแบต',
    snug.ok && snug.warnings.some((w) => w.includes('ระหว่างรอบ')), snug.warnings.join(' | '));

  const none = checkPatrolSchedule({ startTime: '06:00', endTime: '06:30', intervalMin: 60 }, 0);
  ok('ช่วงสั้นกว่าระยะห่าง -> ยังได้ 1 รอบ ไม่ error', none.ok, none.errors.join(' | '));

  const many = checkPatrolSchedule({ startTime: '00:00', endTime: '00:00', intervalMin: 30 }, 300);
  ok('48 รอบต่อวัน -> เตือนว่าถี่มาก',
    many.warnings.some((w) => w.includes('ถี่มาก')), many.warnings.join(' | '));
}

// ===========================================================================
head('6. ภารกิจที่ส่งขึ้นบอร์ด');
// ===========================================================================
{
  const PTS = [
    [18.7910, 98.4283],
    [18.7920, 98.4293],
    [18.7930, 98.4303],
  ];
  const HOME = [18.7900, 98.4273];

  const items = buildPatrolItems(PTS, {
    home: HOME, homeAlt: 0, autoTakeoff: true, takeoffAlt: 10,
    cruiseAlt: 40, endAction: 'rtl',
  });

  ok('รายการแรกเป็น HOME เฟรม GLOBAL',
    items[0].frame === MAV_FRAME_GLOBAL && items[0].current === 1);
  ok('รายการถัดมาเป็น NAV_TAKEOFF', items[1].command === MAV_CMD.NAV_TAKEOFF);
  ok('จุดตรวจใช้ NAV_WAYPOINT เมื่อไม่ได้ตั้งให้ลอยดู',
    items.slice(2, 5).every((i) => i.command === MAV_CMD.NAV_WAYPOINT));
  ok('จุดตรวจทุกจุดใช้ความสูงลาดตระเวน',
    items.slice(2, 5).every((i) => i.alt === 40), items.slice(2, 5).map((i) => i.alt).join(','));
  ok('ปิดท้ายด้วย RTL', items[items.length - 1].command === MAV_CMD.NAV_RETURN_TO_LAUNCH);
  ok('seq เรียงต่อเนื่อง', items.every((it, i) => it.seq === i));

  // ลอยดูที่จุดตรวจ -> ต้องเป็น LOITER_TIME พร้อมวินาทีใน p1
  const hold = buildPatrolItems(PTS, {
    home: HOME, autoTakeoff: true, takeoffAlt: 10, cruiseAlt: 40, loiterSec: 20, endAction: 'rtl',
  });
  const loiters = hold.filter((i) => i.command === MAV_CMD.NAV_LOITER_TIME);
  ok('ตั้งลอยดู -> ทุกจุดตรวจเป็น NAV_LOITER_TIME', loiters.length === 3, String(loiters.length));
  ok('วินาทีที่ลอยดูอยู่ใน p1', loiters.every((i) => i.p1 === 20));
  ok('ลอยดูที่ความสูงลาดตระเวน', loiters.every((i) => i.alt === 40));

  // ความเร็วภารกิจ
  const spd = buildPatrolItems(PTS, { home: HOME, cruiseAlt: 40, missionSpeed: 7, endAction: 'rtl' });
  ok('ตั้งความเร็ว -> มี DO_CHANGE_SPEED p2 = 7',
    spd.some((i) => i.command === MAV_CMD.DO_CHANGE_SPEED && i.p2 === 7));

  // เส้นทางกลับฐาน — ต้องทำงานเหมือนอีกสองหน้าเป๊ะ
  const RET = [[18.7935, 98.4298]];
  const STATION = [18.7905, 98.4278];
  const path = buildPatrolItems(PTS, {
    home: HOME, cruiseAlt: 40, endAction: 'path',
    returnPath: RET, returnAlt: 55, station: STATION,
    stationHoverAlt: 12, stationHoverSec: 5,
  });
  const tail = path.slice(-3);
  ok('ปิดท้ายเป็น WP(ขากลับ) · LOITER(สถานี) · LAND',
    tail.map((i) => i.command).join(',')
      === [MAV_CMD.NAV_WAYPOINT, MAV_CMD.NAV_LOITER_TIME, MAV_CMD.NAV_LAND].join(','),
    tail.map((i) => i.command).join(','));
  ok('จุดขากลับใช้ความสูงขากลับ', tail[0].alt === 55, String(tail[0].alt));
  ok('LAND ที่พิกัดสถานี', tail[2].lat === STATION[0] && tail[2].lng === STATION[1]);

  // ไม่มีจุดตรวจ = ห้ามคืนคำสั่งที่ทำให้ใบพัดหมุน
  const empty = buildPatrolItems([], { home: HOME, cruiseAlt: 40, endAction: 'rtl' });
  ok('ไม่มีจุดตรวจ -> ได้แค่ HOME', empty.length === 1, String(empty.length));
  ok('ไม่มีจุดตรวจ -> ไม่มี TAKEOFF',
    !empty.some((i) => i.command === MAV_CMD.NAV_TAKEOFF));
}

// ===========================================================================
head('7. ค่าที่กรอกผิดรูปแบบต้องไม่หลุดลงบอร์ด');
// ===========================================================================
{
  const PTS = [[18.791, 98.4283], [18.792, 98.4293]];
  const items = buildPatrolItems(PTS, {
    home: [18.79, 98.4273],
    cruiseAlt: '',        // ผู้ใช้ลบตัวเลขในช่องทิ้ง
    takeoffAlt: '',
    loiterSec: 'abc',
    endAction: 'rtl',
  });

  ok('ไม่มี alt ที่เป็น NaN', items.every((i) => Number.isFinite(i.alt)),
    items.map((i) => i.alt).join(','));
  ok('ไม่มี p1 ที่เป็น NaN', items.every((i) => Number.isFinite(i.p1)));
  ok('ไม่มีพิกัดที่เป็น NaN',
    items.every((i) => Number.isFinite(i.lat) && Number.isFinite(i.lng)));
  ok('ความสูงว่าง -> ใช้ค่าปริยาย ไม่ใช่ 0',
    items.slice(2, 4).every((i) => i.alt === PATROL_DEFAULTS.cruiseAlt),
    items.slice(2, 4).map((i) => i.alt).join(','));
  ok('ลอยดูเป็นตัวอักษร -> ถือว่าไม่ลอย',
    !items.some((i) => i.command === MAV_CMD.NAV_LOITER_TIME));

  ok('ไม่ส่ง opts อะไรเลยก็ไม่พัง', buildPatrolItems([]).length === 1);
  ok('points เป็น null ก็ไม่พัง', buildPatrolItems(null, { home: [18.79, 98.4273] }).length === 1);
}

console.log(`\n${'='.repeat(74)}`);
console.log(`ผลรวม: ผ่าน ${pass} / ล้มเหลว ${fail}`);
console.log('='.repeat(74));
process.exit(fail ? 1 : 0);
