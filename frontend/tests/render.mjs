// เรนเดอร์คอมโพเนนต์โครงหน้าจริง ด้วย react-dom/server
//
// ทำไมต้องมีชุดนี้
// ---------------
// `npm run build` ผ่านไม่ได้แปลว่าหน้าจอเรนเดอร์ได้ — build ตรวจแค่ไวยากรณ์
// กับการ import  ความพังที่เจอจริงตอนรื้อ UI เป็นแบบนี้ทั้งนั้น
//
//   · prop ที่เปลี่ยนชื่อแล้วลืมแก้ฝั่งเรียก -> undefined แล้ว .map() พัง
//   · ค่าที่ยังไม่มา (ตอนยังไม่ต่อบอร์ด) -> toFixed() ของ undefined พัง
//   · ตัวเลขที่หาร 0 -> NaN โผล่ให้ผู้ใช้เห็นบนหน้าจอ
//
// ชุดนี้ mount ของจริงแล้วอ่าน HTML ที่ออกมา จับได้ทั้งสามแบบโดยไม่ต้อง
// เปิดเบราว์เซอร์  ที่สำคัญคือเช็ค "ไม่มี undefined/NaN หลุดออกจอ" ซึ่งเป็น
// อาการที่ผู้ใช้เห็นทันทีแต่เทสต์ลอจิกจับไม่ได้เลย
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import HudBar from '../src/components/layout/HudBar.jsx';
import WorkArea from '../src/components/layout/WorkArea.jsx';
import StopListSection from '../src/components/delivery/StopListSection.jsx';
import ReleaseSection from '../src/components/delivery/ReleaseSection.jsx';
import ReturnPathSection from '../src/components/planner/ReturnPathSection.jsx';
import RawMavlink from '../src/components/settings/RawMavlink.jsx';
import { ConnectingModal } from '../src/components/common/Feedback.jsx';
import { SimulationSection } from '../src/components/planner/MissionInfoSection.jsx';
import { useDeliveryPlan } from '../src/hooks/useDeliveryPlan.js';
import { deliverySummary, makeStop } from '../src/lib/delivery.js';

let pass = 0;
let fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass += 1; } else { fail += 1; console.log(`  x FAIL: ${name} ${detail}`); }
};
const render = (el) => renderToStaticMarkup(el);
const noop = () => {};
const hud = (telemetry) => render(React.createElement(HudBar, { telemetry }));

console.log('='.repeat(70));
console.log('  เรนเดอร์โครงหน้า (HUD)');
console.log('='.repeat(70));

// ---------------------------------------------------------------------------
console.log('\n[1] ตอนยังไม่ต่อบอร์ด — ค่ายังไม่มาทั้งหมด');
/**
 * นี่คือสถานะแรกที่ผู้ใช้เห็นทุกครั้งที่เปิดโปรแกรม
 * ถ้าพังตรงนี้ คือเปิดโปรแกรมมาแล้วจอขาว
 */
const empty = hud({});
ok('เรนเดอร์ได้ ไม่ throw', empty.includes('hud'));
ok('ไม่มี undefined หลุดออกจอ', !empty.includes('undefined'), empty.slice(0, 140));
ok('ไม่มี NaN หลุดออกจอ', !empty.includes('NaN'), empty.slice(0, 140));
ok('ความสูงแสดง 0.0 ไม่ใช่ค่าว่าง', empty.includes('0.0'));

// telemetry เป็น undefined ไปเลยก็ต้องไม่พัง (ช่วงก่อน WebSocket ต่อติด)
ok('telemetry = undefined ก็ไม่พัง', render(React.createElement(HudBar, {})).includes('hud'));

// ---------------------------------------------------------------------------
console.log('\n[2] ตอนบินอยู่ — ค่ามาครบ');
const flying = hud({
  connected: true, linkAlive: true, armed: true, mode: 'AUTO',
  alt: 32.4, altAmsl: 342, climbRate: 1.8, speed: 5.2,
  voltage: 15.2, current: 18.4, battery: 78,
  gpsStatus: '3D Fix', sats: 12, gps2Status: 'RTK Fix', sats2: 24,
  currentWaypoint: 3, totalWaypoints: 18, distanceToNext: 42,
});
ok('แสดงความสูงจริง', flying.includes('32.4'));
ok('แสดงอัตราไต่จริง', flying.includes('1.8'));
ok('แสดงความเร็วจริง', flying.includes('5.2'));
ok('แสดงแรงดันแบตจริง', flying.includes('15.2'));
ok('คำนวณแรงดันต่อเซลล์ให้ (15.2 / 4 = 3.80)', flying.includes('3.80'));
ok('เอา GPS ตัวที่ดีที่สุดมาแสดง (RTK Fix ไม่ใช่ 3D Fix)',
  flying.includes('RTK Fix') && !flying.includes('3D Fix'));
ok('แสดงจำนวนดาวของตัวที่ใช้ (24 ไม่ใช่ 12)', flying.includes('24'));
ok('แสดง waypoint ที่กำลังบินไป', flying.includes('3/18'));
ok('แสดงโหมด', flying.includes('AUTO'));
ok('แสดงว่าติดอาวุธ', flying.includes('ARMED'));
ok('ไม่มี undefined/NaN', !/undefined|NaN/.test(flying));

// ---------------------------------------------------------------------------
console.log('\n[3] สถานะอันตรายต้องถูกทำเครื่องหมาย');
/**
 * HUD ไม่ได้มีไว้แค่โชว์เลข — หน้าที่หลักคือ "สะดุดตาตอนมีปัญหา"
 * ถ้าแบตต่ำแล้วยังดูเหมือนปกติ แถบนี้ก็ไม่มีประโยชน์
 */
const lowBatt = hud({ connected: true, linkAlive: true, voltage: 13.6, battery: 12 });
ok('แรงดัน 3.40 V/เซลล์ = ต่ำกว่าเกณฑ์ 3.5 -> ทำเครื่องหมายอันตราย',
  lowBatt.includes('is-bad'));
ok('เน้นช่องแบตให้สะดุดตา', lowBatt.includes('is-alert'));

const okBatt = hud({ connected: true, linkAlive: true, voltage: 16.0, battery: 95 });
ok('แรงดัน 4.00 V/เซลล์ = ปกติ -> ไม่เตือน',
  okBatt.includes('is-good') && !okBatt.includes('is-alert'));

const deadLink = hud({ connected: true, linkAlive: false });
ok('ดองเกิลเสียบอยู่แต่ไม่ได้ยินโดรน -> ขึ้นว่าขาด', deadLink.includes('ขาด'));
ok('ทำเครื่องหมายอันตรายให้ลิงก์', deadLink.includes('is-alert'));

const noLink = hud({ connected: false });
ok('ยังไม่เชื่อมต่อ -> ขึ้นว่าตัดอยู่', noLink.includes('ตัดอยู่'));

const portDead = hud({ connected: true, linkAlive: true, portWriteDead: true });
ok('เขียนพอร์ตไม่ได้ -> มีช่องเตือนเพิ่มขึ้นมา', portDead.includes('เขียนไม่ได้'));

// ---------------------------------------------------------------------------
console.log('\n[4] โหมดที่ไม่ล็อกตำแหน่งต้องต่างจากโหมดที่ล็อก');
// ปล่อยมือจากรีโมตในโหมดที่ไม่ล็อกตำแหน่ง โดรนจะไหลตามลม — ต้องดูออกจาก HUD
const stab = hud({ connected: true, linkAlive: true, armed: true, mode: 'STABILIZE' });
const loiter = hud({ connected: true, linkAlive: true, armed: true, mode: 'LOITER' });
ok('STABILIZE (ไม่ล็อกตำแหน่ง) -> ทำเครื่องหมายให้ระวัง', stab.includes('is-warn'));
ok('LOITER (ล็อกตำแหน่ง) -> ไม่ต้องเตือน', !loiter.includes('is-warn'));
ok('AUTO -> ขึ้นเป็นสีข้อมูล (ทำงานอัตโนมัติ)', flying.includes('is-info'));

// ---------------------------------------------------------------------------
console.log('\n[5] แถบความคืบหน้าภารกิจ');
const noProg = hud({ connected: true, linkAlive: true });
ok('ไม่มีภารกิจทำงาน -> ไม่มีแถบความคืบหน้า', !noProg.includes('hud-progress'));
const prog = hud({
  connected: true, linkAlive: true,
  missionProgress: { type: 'upload', current: 5, total: 20 },
});
ok('กำลังอัปโหลด -> มีแถบความคืบหน้า', prog.includes('hud-progress'));
ok('ความกว้างแถบตรงกับสัดส่วน (5/20 = 25%)', prog.includes('25%'), prog);

// ---------------------------------------------------------------------------
console.log('\n[6] ค่าที่อาจทำให้หาร 0 หรือได้ NaN');
const weird = hud({
  connected: true, linkAlive: true,
  alt: null, climbRate: undefined, speed: NaN,
  voltage: 0, battery: null, sats2: undefined,
  currentWaypoint: null, totalWaypoints: 0,
});
ok('ค่าเสีย/ว่าง ไม่ทำให้ NaN โผล่ออกจอ', !weird.includes('NaN'), weird);
ok('ค่าเสีย/ว่าง ไม่ทำให้ undefined โผล่ออกจอ', !weird.includes('undefined'), weird);
ok('totalWaypoints = 0 -> ไม่แสดงช่อง waypoint', !weird.includes('Waypoint'));

// ---------------------------------------------------------------------------
console.log('\n[7] แผงหน้าส่งของ');
/*
  แผงชุดนี้อ่านค่าจาก hook หลายสิบตัว และเรียก .toFixed() กับตัวเลขที่มาจาก
  ช่องกรอกของผู้ใช้  เป็นจุดที่พังแบบ "จอขาวทั้งหน้า" ได้ง่ายที่สุดในหน้านี้
  จึงต้องเรนเดอร์ของจริงทั้งสามสถานะ: ยังไม่มีจุด · มีจุดแล้ว · ค่ากรอกถูกลบทิ้ง
*/
const HOME = [18.79, 98.4273];
const NOOP = () => {};

/** ห่อ hook จริงไว้ แล้วยัดจุดส่งเข้าไปเฉพาะที่เทสต์ต้องการ */
function DeliveryPanels({ stops = [], blank = false }) {
  const d = useDeliveryPlan({ home: HOME, homeAlt: 0 });
  const withData = stops.length === 0 ? d : {
    ...d,
    stops,
    pending: stops.filter((x) => !x.done),
    summary: deliverySummary(stops, { home: HOME, endAction: 'rtl' }),
    selectedId: stops[0]?.id ?? null,
  };
  // จำลองสถานะที่ผู้ใช้ลบตัวเลขในช่องทิ้งจนเป็นสตริงว่าง
  const plan = blank
    ? { ...withData, cruiseAlt: '', takeoffAlt: '', returnAlt: '', stationHoverAlt: '', stationHoverSec: '' }
    : withData;

  return React.createElement(
    'div',
    null,
    React.createElement(StopListSection, { delivery: plan, pickingStop: false, onPickStop: NOOP, step: '1' }),
    React.createElement(ReleaseSection, { delivery: plan, step: '2' }),
    React.createElement(ReturnPathSection, { plan, toolMode: 'pan', onPickTool: NOOP, step: '3' })
  );
}

const emptyPanels = render(React.createElement(DeliveryPanels, {}));
ok('แผงส่งของเรนเดอร์ได้ตอนยังไม่มีจุดส่ง', emptyPanels.includes('จุดส่งของ'));
ok('ยังไม่มีจุดส่ง -> ไม่มี undefined หลุดออกจอ', !emptyPanels.includes('undefined'));
ok('ยังไม่มีจุดส่ง -> ไม่มี NaN หลุดออกจอ', !emptyPanels.includes('NaN'));

const STOPS = [
  makeStop(18.791, 98.4283, { id: 'a', label: 'บ้าน 42', dropAlt: 4, weightKg: 1.5 }),
  makeStop(18.792, 98.4293, { id: 'b', dropAlt: 5 }),
  makeStop(18.793, 98.4303, { id: 'c', dropAlt: 3, done: true }),
];
const withStops = render(React.createElement(DeliveryPanels, { stops: STOPS }));
ok('มีจุดส่งแล้ว -> เรนเดอร์ได้', withStops.includes('stop-list'));
ok('มีจุดส่งแล้ว -> ไม่มี undefined หลุดออกจอ', !withStops.includes('undefined'), withStops.slice(0, 200));
ok('มีจุดส่งแล้ว -> ไม่มี NaN หลุดออกจอ', !withStops.includes('NaN'), withStops.slice(0, 200));
ok('แสดงชื่อที่หมายที่ตั้งไว้', withStops.includes('บ้าน 42'));
ok('จุดที่ยังไม่มีชื่อได้ชื่อปริยายตามลำดับ', withStops.includes('จุดที่ 2'));
// จุดที่ส่งแล้วต้องถูกทำเครื่องหมาย ไม่ใช่หายไปจากลิสต์
ok('จุดที่ส่งแล้วยังอยู่ในลิสต์และถูกทำเครื่องหมาย', withStops.includes('is-done'));
ok('แสดงน้ำหนักที่กรอกไว้', withStops.includes('1.5'));

/*
  สถานะ "ผู้ใช้ลบตัวเลขในช่องทิ้ง" คือตัวที่ทำให้จอขาวได้จริง

  ค่าจากช่องกรอกเป็นสตริงว่าง แล้วโค้ดที่เรียก .toFixed() กับมันจะพัง
  ทั้งหน้า — ไม่ใช่แค่ช่องนั้นว่าง
*/
const blankPanels = render(React.createElement(DeliveryPanels, { stops: STOPS, blank: true }));
ok('ลบตัวเลขในช่องทิ้ง -> ยังเรนเดอร์ได้ ไม่จอขาว', blankPanels.includes('stop-list'));
ok('ลบตัวเลขในช่องทิ้ง -> ไม่มี NaN หลุดออกจอ', !blankPanels.includes('NaN'), blankPanels.slice(0, 200));
ok('ลบตัวเลขในช่องทิ้ง -> ไม่มี undefined หลุดออกจอ', !blankPanels.includes('undefined'));

// ---------------------------------------------------------------------------
console.log('\n[8] โครงพื้นที่ทำงาน (WorkArea)');
/*
  WorkArea มีโค้ดที่อ่านขนาดหน้าจอกับ localStorage ตั้งแต่ตอนสร้าง state
  ซึ่งทั้งสองอย่างไม่มีอยู่จริงตอนเรนเดอร์ฝั่งเซิร์ฟเวอร์  ถ้าไม่ได้กันไว้
  จะ throw ตั้งแต่บรรทัดแรก แล้วทุกหน้าที่มีแผนที่จอขาวพร้อมกันหมด
  (หน้าวางแผน · ส่งของ · ลาดตระเวน · สถานะ — คือเกือบทั้งแอป)
*/
const wa = render(React.createElement(WorkArea, {
  map: React.createElement('div', { className: 'fake-map' }, 'map'),
  title: 'วางแผนการบิน',
  summary: '12 จุด',
  children: React.createElement('div', null, 'เนื้อในแผง'),
  footer: React.createElement('button', null, 'ส่งขึ้นโดรน'),
  storageKey: 'panel.test',
}));
ok('เรนเดอร์ได้ ไม่ throw', wa.includes('workspace'));
ok('มีแผนที่อยู่ข้างใน', wa.includes('fake-map'));
ok('มีแผงข้าง', wa.includes('side-panel'));
ok('หัวแผงแสดงชื่อ', wa.includes('วางแผนการบิน'));
ok('แสดงข้อความสรุป', wa.includes('12 จุด'));
ok('มีแถบปุ่มท้ายแผง', wa.includes('side-panel-foot'));
ok('ไม่มี undefined หลุดออกจอ', !wa.includes('undefined'), wa.slice(0, 200));
ok('ไม่มี NaN หลุดออกจอ', !wa.includes('NaN'), wa.slice(0, 200));

// ไม่ส่ง footer มาก็ต้องไม่พัง และต้องไม่มีแถบเปล่า ๆ โผล่
const noFoot = render(React.createElement(WorkArea, {
  map: React.createElement('div', null, 'm'),
  title: 'ลาดตระเวน',
  children: React.createElement('div', null, 'x'),
}));
ok('ไม่มี footer -> ไม่มีแถบท้ายแผง', !noFoot.includes('side-panel-foot'));
ok('ไม่มี storageKey ก็ไม่พัง', noFoot.includes('side-panel'));

// ---------------------------------------------------------------------------
console.log('\n[9] แท็บดีบัก MAVLink ดิบ');
/*
  เรนเดอร์ครั้งแรกเกิดก่อน effect ยิงไปขอข้อมูล — ตอนนั้นยังไม่มีอะไรเลย
  (lines ว่าง · rates ว่าง · caps เป็น null) ซึ่งเป็นสถานะที่พังง่ายที่สุด
  ถ้าโค้ดเผลออ่าน .length หรือ .toFixed() ของค่าที่ยังไม่มา
*/
const rawTab = render(React.createElement(RawMavlink, { pixhawkConnected: false }));
ok('เรนเดอร์ได้ ไม่ throw', rawTab.includes('raw-console'));
ok('ยังไม่ต่อบอร์ด -> เตือนว่าจะไม่มีของใหม่', rawTab.includes('ยังไม่ได้เชื่อมต่อบอร์ด'));
ok('บอกว่าไม่แปลเป็นไทย', rawTab.includes('ไม่แปลเป็นไทย'));
ok('ชี้ทางไปแท็บข้อความระบบสำหรับคนที่อยากอ่านง่าย', rawTab.includes('ข้อความระบบ'));
ok('มีแถบควบคุม', rawTab.includes('raw-toolbar'));
ok('ไม่มี undefined หลุดออกจอ', !rawTab.includes('undefined'), rawTab.slice(0, 220));
ok('ไม่มี NaN หลุดออกจอ', !rawTab.includes('NaN'), rawTab.slice(0, 220));

const rawConn = render(React.createElement(RawMavlink, { pixhawkConnected: true }));
ok('ต่อบอร์ดแล้ว -> ไม่ขึ้นคำเตือนนั้น', !rawConn.includes('ยังไม่ได้เชื่อมต่อบอร์ด'));

// ---------------------------------------------------------------------------
console.log('\n[10] แผงจำลองการบิน — ความสูงเหนือพื้นกับเฟรม AMSL');
/*
  เลข AMSL ดิบบอกไม่ได้ว่าโดรนลอยสูงแค่ไหน (พื้นที่บนดอยอาจสูง ~340 ม.อยู่แล้ว)
  แผงนี้จึงต้องโชว์ "เหนือพื้น" เป็นตัวเลขหลัก แล้ววงเล็บ AMSL ไว้ให้เทียบ

  เนื้อในของแผงถูกถอดออกจาก DOM ตอนพับ (CollapsibleSection) และบนโหนดไม่มี
  window ให้ useOpen อ่าน จึงต้องวางตัวแทน localStorage ที่ตอบว่า "กางอยู่"
  ก่อนเรนเดอร์ ไม่งั้นได้แต่หัวแถบเปล่า ๆ แล้วเทสต์ผ่านทั้งที่ไม่ได้ตรวจอะไร
*/
const withPanelOpen = (el) => {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const prev = globalThis.window;
  globalThis.window = { localStorage: { getItem: () => '1', setItem: () => {} }, innerWidth: 1600 };
  try {
    return render(el);
  } finally {
    if (had) globalThis.window = prev;
    else delete globalThis.window;
  }
};

const ROUTE = [
  { lat: 18.79, lng: 98.4273, alt: 340, phase: 'takeoff' },
  { lat: 18.79, lng: 98.4273, alt: 350, phase: 'takeoff' },
  { lat: 18.80, lng: 98.4373, alt: 370, phase: 'mission' },
];
const simBase = {
  isSimulating: false, setIsSimulating: noop, simSpeed: 2, setSimSpeed: noop,
  simPosition: [18.795, 98.4323], simPhase: 'mission', simDone: false,
  progress: 0.5, reset: noop,
};

const amslPanel = withPanelOpen(React.createElement(SimulationSection, {
  sim: { ...simBase, simAlt: 370, simAltAgl: 30, groundAlt: 340 },
  route: ROUTE,
  altFrameId: 'absolute',
}));
// กันเทสต์หลอกตัวเอง: ถ้าแผงยังพับอยู่ ข้อข้างล่างจะผ่านหมดโดยไม่ได้ตรวจอะไร
ok('แผงกางจริง (เนื้อในอยู่ใน DOM)', amslPanel.includes('fold-body'), amslPanel.slice(0, 160));
ok('โชว์ความสูงเหนือพื้นเป็นตัวเลขหลัก', amslPanel.includes('30.0'));
ok('มีคำว่า "เหนือพื้น" กำกับ', amslPanel.includes('เหนือพื้น'));
ok('วงเล็บบอกค่า AMSL ไว้ด้วย', amslPanel.includes('AMSL 370'));

const relPanel = withPanelOpen(React.createElement(SimulationSection, {
  sim: { ...simBase, simAlt: 30, simAltAgl: 30, groundAlt: 0 },
  route: [{ lat: 18.79, lng: 98.4273, alt: 0, phase: 'takeoff' },
    { lat: 18.80, lng: 98.4373, alt: 30, phase: 'mission' }],
  altFrameId: 'relative',
}));
ok('เฟรม relative ไม่ต้องรก AMSL ในวงเล็บ', !relPanel.includes('AMSL'));
ok('เฟรม relative ก็ยังโชว์ความสูงถูก', relPanel.includes('30.0'));

/*
  เลือก AMSL แต่ยังไม่ต่อบอร์ด = ไม่รู้ความสูงพื้น ต้องบอกว่าช่วงไต่/ลงเชื่อไม่ได้
  ไม่ใช่แสดงการจำลองที่ผิดเฉย ๆ โดยไม่บอกอะไร
*/
const unknown = withPanelOpen(React.createElement(SimulationSection, {
  sim: { ...simBase, simAlt: 370, simAltAgl: 370, groundAlt: 0 },
  route: ROUTE,
  altFrameId: 'absolute',
}));
ok('AMSL แต่ไม่รู้ความสูงพื้น -> เตือน', unknown.includes('ยังไม่รู้ความสูงพื้น'));
ok('เฟรม relative ไม่ต้องเตือนเรื่องนี้', !relPanel.includes('ยังไม่รู้ความสูงพื้น'));
ok('ต่อบอร์ดแล้ว (รู้ความสูงพื้น) ไม่ต้องเตือน', !amslPanel.includes('ยังไม่รู้ความสูงพื้น'));
ok('ไม่มี undefined/NaN หลุดออกจอ', !/undefined|NaN/.test(amslPanel + relPanel + unknown));

// ---------------------------------------------------------------------------
console.log('\n[11] หน้าต่างเชื่อมต่อบอร์ด — ต้องบอกสาเหตุเมื่อต่อไม่ติด');
/*
  ของเดิมเรียก API แล้วทิ้งคำตอบ ต่อไม่ติดก็แค่หน้าต่างปิดไปเฉย ๆ
  ทั้งที่ backend ส่งสาเหตุกลับมาแล้ว — เป็นจุดที่เจ็บที่สุดตอนต่อบอร์ดจริง
  ครั้งแรก เพราะอาการของ "baud ไม่ตรง / เลือกพอร์ตผิด / วิทยุไม่เปิด /
  backend ไม่ได้รัน" เหมือนกันหมดบนจอ
*/
const connBusy = render(React.createElement(ConnectingModal, {
  info: { mode: 'connect', port: 'COM7', baud: 57600 },
}));
ok('กำลังเชื่อมต่อ -> โชว์ความคืบหน้า', connBusy.includes('กำลังเชื่อมต่อบอร์ด'));
ok('บอกพอร์ตและ baud ที่กำลังลอง',
  connBusy.includes('COM7') && connBusy.includes('57600'));

const REASON = 'ไม่ได้รับ heartbeat จาก Autopilot ภายใน 15 วินาที';
const connFail = render(React.createElement(ConnectingModal, {
  info: { mode: 'connect', port: 'COM7', baud: 57600, error: REASON },
  onDismiss: noop,
}));
ok('ล้มเหลว -> ขึ้นหัวเรื่องว่าไม่สำเร็จ', connFail.includes('เชื่อมต่อบอร์ดไม่สำเร็จ'));
ok('ล้มเหลว -> แสดงสาเหตุจาก backend ตรง ๆ', connFail.includes(REASON));
ok('ล้มเหลว -> ยังบอกพอร์ต/baud ที่ลองไว้',
  connFail.includes('COM7') && connFail.includes('57600'));
ok('ล้มเหลว -> แนะ baud ที่ถูกของ USB กับวิทยุ',
  connFail.includes('115200') && connFail.includes('57600'));
ok('ล้มเหลว -> มีปุ่มปิด', connFail.includes('ปิด'));
ok('ล้มเหลว -> ไม่โชว์แถบความคืบหน้าค้างไว้',
  !connFail.includes('กำลังเชื่อมต่อบอร์ด'));
ok('ไม่มี undefined/NaN หลุดออกจอ', !/undefined|NaN/.test(connFail), connFail.slice(0, 200));

// ไม่มี info = ไม่ต้องมีหน้าต่างอะไรเลย
ok('info = null -> ไม่เรนเดอร์อะไร',
  render(React.createElement(ConnectingModal, { info: null })) === '');

const disc = render(React.createElement(ConnectingModal, { info: { mode: 'disconnect' } }));
ok('ตัดการเชื่อมต่อ -> ข้อความคนละอัน', disc.includes('กำลังตัดการเชื่อมต่อ'));

console.log('\n' + '='.repeat(70));
console.log(`ผลรวม: ผ่าน ${pass} / ล้มเหลว ${fail}`);
console.log('='.repeat(70));
process.exit(fail ? 1 : 0);
