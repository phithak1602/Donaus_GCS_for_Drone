// ==========================================
// เส้นทางสำหรับการจำลองการบิน
// ==========================================
//
// ทำไมต้องมีไฟล์นี้
// ---------------
// ของเดิมตัวจำลองรับแค่ลิสต์พิกัดของภารกิจ (rawWaypoints) แล้วจบที่จุดสุดท้าย
// ผลคือสิ่งที่ดูไม่ได้เลยคือ "ขากลับ" ซึ่งเป็นช่วงที่คนอยากตรวจมากที่สุด —
// เพราะเป็นช่วงเดียวที่ผู้ใช้วาดเส้นเองกับมือ แล้วอยากรู้ว่าโดรนจะเดินตามไหม
//
// ไฟล์นี้แปลง "แผน" ให้เป็น "ลำดับจุดที่โดรนจะไปจริง" โดยเดินตามตรรกะเดียวกับ
// appendMissionEnding() ใน missionFormat.js เป๊ะ ๆ  ถ้าสองที่นี้ไม่ตรงกัน
// ตัวจำลองจะโกหก ซึ่งแย่กว่าไม่มีตัวจำลองเลย
//
// แต่ละจุดมีความสูงกับ "ช่วง" (phase) ติดมาด้วย เพื่อให้หน้าจอบอกได้ว่าตอนนี้
// โดรนอยู่ช่วงไหนของภารกิจ ไม่ใช่เห็นแค่หมุดเลื่อนไปเฉย ๆ
import { DRONE_DEFAULTS } from '../config.js';

/**
 * ชื่อช่วงของภารกิจ — ใช้เลือกสีหมุดและข้อความบนหน้าจอ
 *
 * ต้องแยก 'land' ออกจาก 'station' เพราะสองช่วงนี้ความเร็วแนวดิ่งต่างกันมาก
 * (ลดระดับปกติ 1.5 ม./วิ · ช่วงแตะพื้นใช้ LAND_SPEED 0.5 ม./วิ)
 */
export const SIM_PHASES = {
  takeoff: { label: 'บินขึ้น', color: '#fbbf24' },
  mission: { label: 'บินภารกิจ', color: '#6aa5fa' },
  patrol: { label: 'ตรวจจุด', color: '#6aa5fa' },
  drop: { label: 'ปล่อยของ', color: '#fbbf24' },
  return: { label: 'บินกลับตามเส้นที่วาด', color: '#4ade80' },
  rtl: { label: 'กลับฐาน (RTL)', color: '#a78bfa' },
  station: { label: 'เข้าสถานี', color: '#4ade80' },
  land: { label: 'ลงจอด', color: '#f87171' },
};

const num = (v, fallback) => {
  if (v === '' || v === null || v === undefined) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

/**
 * ระดับ "พื้น" ในหน่วยเดียวกับความสูงของแผน
 *
 * ทำไมต้องมี
 * ---------
 * เฟรม relative กับ terrain นับความสูงจาก 0 ที่พื้น — จุดบินขึ้นและจุดแตะพื้น
 * จึงเป็น 0 ตรง ๆ  แต่เฟรม absolute (AMSL) นับจากระดับน้ำทะเล พื้นที่บินจริง
 * ไม่ได้อยู่ที่ 0  ของเดิมใส่ 0 ให้ทุกเฟรม ผลคือเวลาเลือก AMSL ตัวจำลองจะ
 *
 *   · เริ่มบินขึ้นจากระดับน้ำทะเล แล้วไต่ไปถึงความสูงภารกิจ ซึ่งบนพื้นที่สูง
 *     (พื้นสูง ~340 ม.) หมายถึงหมุดอยู่ "ใต้ดิน" เกือบทั้งภารกิจ
 *   · ตอนลงจอดต้องร่วงจาก 370 ลงไป 0 = 370 เมตร ที่ความเร็วลงจอด 0.5 ม./วิ
 *     กลายเป็น 12 นาที ทั้งที่ของจริงลงจาก 30 เมตรใช้ไม่ถึงนาที
 *
 * ค่านี้มาจาก HOME_POSITION ของบอร์ด (telemetry.home.alt เป็นเมตร AMSL)
 * ยังไม่ต่อบอร์ด = ยังไม่รู้ความสูงพื้น ต้องถอยไปใช้ 0 แล้วบอกผู้ใช้ด้วยว่า
 * ช่วงไต่/ลงในการจำลองรอบนั้นเชื่อไม่ได้ (หน้าเว็บแสดงคำเตือนให้)
 *
 * @param {string} altFrame  'relative' | 'terrain' | 'absolute'
 * @param {number|null} homeAlt ความสูง HOME จากบอร์ด (เมตร AMSL)
 */
export function simGroundAlt(altFrame, homeAlt) {
  if (altFrame !== 'absolute') return 0;
  return num(homeAlt, 0);
}

/**
 * สร้างลำดับจุดที่โดรนจะบินจริง ตั้งแต่ยกตัวขึ้นจนแตะพื้น
 *
 * @param {object} opts
 * @param {Array<[number,number]>} opts.points     จุดของภารกิจ
 * @param {number[]|number} opts.altitudes         ความสูงรายจุด
 * @param {Array<object>} [opts.missionNodes]      ลำดับจุดที่สร้างมาเองแล้ว
 *        ใช้แทน points/altitudes — สำหรับภารกิจที่ท่าบินระหว่างจุดไม่ใช่
 *        "บินตรงจากจุดหนึ่งไปอีกจุดที่ความสูงเดียว"  เช่นงานส่งของที่ต้อง
 *        ลดระดับลงไปปล่อยของแล้วไต่กลับขึ้นทุกจุด  ถ้าปล่อยให้ไฟล์นี้เดาเอง
 *        ตัวจำลองจะแสดงว่าโดรนบินฉิวผ่านทุกจุด ซึ่งไม่ใช่สิ่งที่เกิดขึ้นจริง
 * @param {boolean} opts.autoTakeoff               มีคำสั่งบินขึ้นอัตโนมัติไหม
 * @param {number} opts.takeoffAlt                 ความสูงตอนบินขึ้น
 * @param {string} opts.endAction                  'rtl' | 'land' | 'hold' | 'path'
 * @param {Array<[number,number]>} opts.returnPath เส้นทางกลับที่วาดเอง
 * @param {number} opts.returnAlt                  ความสูงขากลับ
 * @param {[number,number]|null} opts.station      จุดลงจอด
 * @param {number} opts.stationHoverAlt            ความสูงที่ลอยรอเหนือสถานี
 * @param {number} opts.stationHoverSec            ลอยรอเหนือสถานีกี่วินาทีก่อนลง
 * @param {[number,number]|null} opts.home         ตำแหน่ง HOME (ใช้กับ RTL)
 * @param {number} opts.rtlAlt                     RTL_ALT ของบอร์ด (เมตร)
 * @param {number} [opts.groundAlt]                ระดับพื้นในหน่วยเดียวกับ
 *        ความสูงของแผน — 0 สำหรับเฟรม relative/terrain และเท่ากับความสูง
 *        AMSL ของ HOME สำหรับเฟรม absolute (ดู simGroundAlt)
 * @returns {Array<{lat:number, lng:number, alt:number, phase:string}>}
 */
export function buildSimRoute(opts = {}) {
  const {
    points = [],
    altitudes = DRONE_DEFAULTS.cruiseAlt,
    missionNodes = null,
    autoTakeoff = true,
    takeoffAlt = DRONE_DEFAULTS.takeoffAlt,
    endAction = 'rtl',
    returnPath = [],
    returnAlt = DRONE_DEFAULTS.returnAlt,
    station = null,
    stationHoverAlt = DRONE_DEFAULTS.stationHoverAlt,
    stationHoverSec = DRONE_DEFAULTS.stationHoverSec,
    home = null,
    rtlAlt = 15,
    groundAlt = 0,
  } = opts;

  /*
    ระดับพื้น — ทุกที่ที่เคยเขียน 0 ตรง ๆ ต้องใช้ค่านี้แทน

    เฟรม relative/terrain ได้ 0 เหมือนเดิมเป๊ะ ๆ จึงไม่กระทบของที่ใช้อยู่
  */
  const ground = num(groundAlt, 0);

  const pts = Array.isArray(points) ? points : [];
  const custom = Array.isArray(missionNodes) && missionNodes.length > 0 ? missionNodes : null;
  if (!custom && pts.length === 0) return [];

  const nodes = [];
  /**
   * @param {number} [holdSec] ลอยนิ่งอยู่ตรงจุดนี้กี่วินาทีก่อนไปต่อ
   *        ตรงกับ p1 ของ NAV_LOITER_TIME ในภารกิจจริง — ถ้าไม่มี ตัวจำลอง
   *        จะบินผ่านสถานีไปเฉย ๆ ทั้งที่ของจริงหยุดลอยรออยู่หลายวินาที
   */
  const add = (ll, alt, phase, holdSec = 0) => {
    if (!ll || !Number.isFinite(ll[0]) || !Number.isFinite(ll[1])) return;
    nodes.push({
      lat: ll[0],
      lng: ll[1],
      // ห้ามต่ำกว่าพื้น — เฟรม AMSL พื้นไม่ได้อยู่ที่ 0
      alt: Math.max(ground, num(alt, ground)),
      phase,
      holdSec: Math.max(0, num(holdSec, 0)),
    });
  };

  const altAt = (i) => {
    const a = Array.isArray(altitudes) ? altitudes[i] : altitudes;
    return num(a, DRONE_DEFAULTS.cruiseAlt);
  };

  /*
    ---- 1. บินขึ้น ----

    ไต่ขึ้นตรงจุดที่ยืนอยู่ ไม่ใช่ไต่เฉียงไปหาจุดแรก — NAV_TAKEOFF ของ Copter
    ใช้ lat/lng = 0 ซึ่งแปลว่า "ขึ้นตรง ๆ ตรงนี้"

    จุดสำรองต้องดูจากลำดับที่ใช้จริง ไม่ใช่ points เสมอ
    -------------------------------------------------
    หน้าที่ส่ง missionNodes มา (ส่งของ · ลาดตระเวน) ไม่ได้ส่ง points มาด้วย
    ของเดิมถอยไปใช้ pts[0] ซึ่งเป็น undefined  พอยังไม่ได้ต่อบอร์ด (home
    เป็น null) จึงไม่มีจุดตั้งต้นเลย แล้ว add() ก็ข้ามทั้งช่วงบินขึ้นและ
    ช่วงกลับฐานไปเงียบ ๆ — การจำลองเลยเริ่มที่จุดแรกกลางอากาศแล้วจบลอยค้าง
  */
  const bodyFirst = custom ? [custom[0].lat, custom[0].lng] : pts[0];
  const launch = home && Number.isFinite(home[0]) ? home : bodyFirst;
  if (autoTakeoff) {
    const toAlt = num(takeoffAlt, DRONE_DEFAULTS.takeoffAlt);
    add(launch, ground, 'takeoff');
    add(launch, toAlt, 'takeoff');
  }

  // ---- 2. บินภารกิจ ----
  if (custom) {
    custom.forEach((n) => add([n.lat, n.lng], n.alt, n.phase || 'mission', n.holdSec));
  } else {
    pts.forEach((p, i) => add(p, altAt(i), 'mission'));
  }

  /*
    ---- 3. ปิดท้ายภารกิจ ----

    ลำดับตรงนี้ต้องตรงกับ appendMissionEnding() ใน lib/missionFormat.js
    รวมถึงกรณีถอยไปใช้ RTL เมื่อเลือกโหมด 'path' แต่ไม่ได้ปักจุดลงจอด
    ถ้าตัวจำลองแสดงอย่างหนึ่งแต่ของที่อัปโหลดเป็นอีกอย่าง มันก็ไร้ประโยชน์
  */
  /*
    จุดสุดท้ายของภารกิจ = ที่ที่เส้นทางกลับเริ่มจริง

    ต้องอ่านจากลำดับที่ใช้จริง ไม่ใช่จาก points เสมอ  ภารกิจส่งของจบที่
    "ไต่กลับขึ้นความสูงเดินทางเหนือจุดส่งสุดท้าย" ซึ่งความสูงคนละค่ากับ
    ความสูงปล่อยของของจุดนั้น
  */
  const lastNode = nodes[nodes.length - 1];
  const lastLL = lastNode ? [lastNode.lat, lastNode.lng] : pts[pts.length - 1];
  const lastAlt = lastNode ? lastNode.alt : altAt(pts.length - 1);
  const rAltRaw = num(returnAlt, 0);
  const rAlt = rAltRaw > 0 ? rAltRaw : lastAlt;
  const path = Array.isArray(returnPath) ? returnPath : [];
  const usePath = endAction === 'path' && station;

  if (usePath) {
    path.forEach((p) => add(p, rAlt, 'return'));

    const hRaw = num(stationHoverAlt, 0);
    add(station, hRaw > 0 ? hRaw : rAlt, 'station', stationHoverSec);
    add(station, ground, 'land');
  } else if (endAction === 'path' || endAction === 'rtl') {
    // ไม่มีจุดสถานี = ระบบจะส่ง RTL ขึ้นไปจริง ๆ ตัวจำลองต้องแสดงแบบนั้นด้วย
    const home2 = launch;
    /*
      RTL_ALT นับจาก HOME เสมอ ไม่ว่าภารกิจจะใช้เฟรมไหน

      พารามิเตอร์ RTL_ALT ของ ArduPilot เป็น "ความสูงเหนือจุดปล่อย" ตายตัว
      (ไม่มีโหมด AMSL ให้เลือก) ถ้าเอามาเทียบกับความสูงภารกิจที่เป็น AMSL
      ตรง ๆ ค่า 15 จะแพ้ 370 ทุกครั้ง แล้วตัวจำลองจะไม่แสดงการไต่ขึ้นก่อน
      กลับฐานเลย ทั้งที่ของจริงไต่ — ต้องบวกระดับพื้นเข้าไปก่อนเทียบ

      และ RTL ไต่ขึ้นเฉพาะเมื่อตอนนี้ต่ำกว่า RTL_ALT (ถ้าสูงกว่าแล้วบินกลับ
      ที่ความสูงเดิม) ซึ่ง Math.max ให้ผลตรงนั้นอยู่แล้ว
    */
    const climbTo = Math.max(ground + num(rtlAlt, 15), lastAlt);
    add(lastLL, climbTo, 'rtl');
    add(home2, climbTo, 'rtl');
    add(home2, ground, 'land');
  } else if (endAction === 'land') {
    add(lastLL, ground, 'land');
  }
  // 'hold' = ไม่ใส่อะไรต่อ โดรนลอยค้างที่จุดสุดท้าย

  // ตัดจุดที่ซ้ำกับจุดก่อนหน้าแบบเป๊ะ ๆ ออก เพราะมันคือขาที่ยาว 0 ทั้งแนวราบ
  // และแนวดิ่ง ซึ่งทำให้ตัวจำลองวนอยู่กับที่
  return nodes.filter((n, i) => {
    if (i === 0) return true;
    if (n.holdSec > 0) return true;   // จุดที่ต้องลอยรอ ตัดทิ้งไม่ได้
    const p = nodes[i - 1];
    return !(p.lat === n.lat && p.lng === n.lng && p.alt === n.alt);
  });
}

export default buildSimRoute;
