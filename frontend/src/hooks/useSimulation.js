// ==========================================
// จำลองการบินของโดรนตามภารกิจที่วางไว้
// ==========================================
//
// ของเดิมทำอะไร และทำไมต้องรื้อ
// ---------------------------
// ของเดิมรับลิสต์พิกัดล้วนแล้วเลื่อนหมุดไปทีละจุด จบที่จุดสุดท้ายของภารกิจ
// ซึ่งมีปัญหาสองข้อ
//
//   1. ไม่มีขากลับเลย — ซึ่งเป็นช่วงเดียวที่ผู้ใช้วาดเส้นเองกับมือ และเป็น
//      ช่วงที่อยากตรวจที่สุดว่า "โดรนจะเดินตามเส้นที่วาดไหม"
//   2. ไม่มีความสูง — ช่วงไต่ขึ้นกับช่วงลงจอดจึงหายไปทั้งคู่ ทั้งที่ช่วงลงจอด
//      เป็นช่วงที่ใช้เวลานานที่สุดของภารกิจจริง (LAND_SPEED ช้ากว่าบินราบ 10 เท่า)
//
// ตอนนี้รับ "เส้นทางจำลอง" จาก lib/simRoute.js ซึ่งมีความสูงกับชื่อช่วงติดมา
// แล้วเดินตามนั้นทั้งแนวราบและแนวดิ่ง
//
// ความเร็วแนวดิ่งคิดยังไง
// ---------------------
// ตัวเลขที่ผู้ใช้ปรับคือความเร็ว "แนวราบ"  ส่วนแนวดิ่งคิดจากสัดส่วนจริงของ
// โดรน (ไต่ 2.5 · ร่วง 1.5 · แตะพื้น 0.5 เทียบกับบินราบ 5.0 ม./วิ) คูณกับ
// ความเร็วที่ตั้งไว้  เร่งความเร็วดูทีเดียวทั้งภารกิจได้ โดยสัดส่วนของแต่ละ
// ช่วงยังถูกต้องอยู่ — ช่วงลงจอดยังกินเวลานานกว่าช่วงอื่นเห็นได้ชัด
import { useCallback, useEffect, useRef, useState } from 'react';
import * as turf from '@turf/turf';

import { DRONE_DEFAULTS } from '../config';

/** ทุกกี่มิลลิวินาทีถึงขยับหนึ่งที */
const TICK_MS = 100;

/** สัดส่วนความเร็วแนวดิ่งเทียบกับความเร็วบินราบ */
const CLIMB_RATIO = DRONE_DEFAULTS.climbSpeed / DRONE_DEFAULTS.cruiseSpeed;
const DESCENT_RATIO = DRONE_DEFAULTS.descentSpeed / DRONE_DEFAULTS.cruiseSpeed;
const LAND_RATIO = DRONE_DEFAULTS.landSpeed / DRONE_DEFAULTS.cruiseSpeed;

/**
 * เวลาที่ใช้บินขาหนึ่ง (วินาที)
 *
 * แนวราบกับแนวดิ่งเกิดพร้อมกัน ไม่ใช่ทำทีละอย่าง — ขาหนึ่งจึงใช้เวลาเท่ากับ
 * "อันที่ช้ากว่า" ไม่ใช่ผลบวกของสองอย่าง
 */
function legSeconds(from, to, speed) {
  const dHoriz = turf.distance(
    turf.point([from.lng, from.lat]),
    turf.point([to.lng, to.lat])
  ) * 1000;

  const dz = to.alt - from.alt;
  let vSpeed;
  if (dz > 0) vSpeed = speed * CLIMB_RATIO;
  else vSpeed = speed * (to.phase === 'land' ? LAND_RATIO : DESCENT_RATIO);

  const tHoriz = speed > 0 ? dHoriz / speed : 0;
  const tVert = vSpeed > 0 ? Math.abs(dz) / vSpeed : 0;
  return { seconds: Math.max(tHoriz, tVert), dHoriz };
}

/**
 * @param {Array<{lat,lng,alt,phase}>} route เส้นทางจาก buildSimRoute()
 * @param {number} [groundAlt] ระดับพื้นในหน่วยเดียวกับความสูงของแผน
 *        (0 สำหรับเฟรม relative/terrain · ความสูง AMSL ของ HOME สำหรับ AMSL)
 *        ใช้คำนวณ simAltAgl = ความสูงเหนือพื้นจริง ซึ่งเป็นตัวเลขที่คนดู
 *        แล้วรู้ทันทีว่า "โดรนลอยสูงแค่ไหน" — เลข AMSL ดิบบอกไม่ได้
 */
export function useSimulation(route, groundAlt = 0) {
  const [isSimulating, setIsSimulating] = useState(false);
  const [simSpeed, setSimSpeed] = useState(2);
  const [simIndex, setSimIndex] = useState(0);
  const [simPosition, setSimPosition] = useState(null);
  const [simHeading, setSimHeading] = useState(0);
  const [simAlt, setSimAlt] = useState(0);
  const [simPhase, setSimPhase] = useState(null);
  const [simDone, setSimDone] = useState(false);

  // เก็บสถานะการเดินไว้ใน ref เพราะ setInterval ต้องอ่านค่าล่าสุดทุก tick
  // ถ้าอ่านจาก state ตรง ๆ มันจะค้างอยู่กับค่าตอนที่ effect ถูกสร้าง
  const ref = useRef({ leg: 0, t: 0, heading: 0, hold: 0 });

  const reset = useCallback(() => {
    setIsSimulating(false);
    setSimPosition(null);
    setSimIndex(0);
    setSimAlt(0);
    setSimPhase(null);
    setSimDone(false);
    ref.current = { leg: 0, t: 0, heading: 0, hold: 0 };
  }, []);

  /*
    เปลี่ยนแผนระหว่างจำลองอยู่ = ต้องเริ่มใหม่

    ถ้าไม่รีเซ็ต ดัชนีขาที่ค้างอยู่จะชี้ไปยังขาของเส้นทางเก่า ซึ่งอาจยาวกว่า
    เส้นทางใหม่ แล้วหมุดจะกระโดดไปโผล่คนละที่โดยไม่มีอะไรบอก
  */
  const lenRef = useRef(route?.length ?? 0);
  useEffect(() => {
    const len = route?.length ?? 0;
    if (len !== lenRef.current) {
      lenRef.current = len;
      reset();
    }
  }, [route, reset]);

  useEffect(() => {
    if (!isSimulating || !Array.isArray(route) || route.length < 2) return undefined;

    // เริ่มที่จุดแรกของเส้นทางเสมอ
    if (!simPosition) {
      const s = route[0];
      setSimPosition([s.lat, s.lng]);
      setSimAlt(s.alt);
      setSimPhase(s.phase);
    }

    /*
      อัตราเร่งของการเล่นเทียบกับเวลาจริง

      ความเร็วที่ผู้ใช้ตั้งคือความเร็วแนวราบ ถ้าตั้ง 10 ม./วิ ขณะที่โดรนจริง
      บิน 5 ม./วิ แปลว่ากำลังดูแบบเร่ง 2 เท่า  เวลาที่ "ลอยนิ่งอยู่กับที่"
      จึงต้องถูกหารด้วยอัตรานี้ด้วย ไม่งั้นช่วงลอยรอจะกินเวลาเท่าของจริง
      ทั้งที่ช่วงอื่นเร่งไปแล้ว — สัดส่วนของภารกิจจะเพี้ยน
    */
    const rate = Math.max(0.01, simSpeed / DRONE_DEFAULTS.cruiseSpeed);

    const timer = setInterval(() => {
      const st = ref.current;

      // ลอยนิ่งอยู่กับที่ตามเวลาที่ตั้งไว้ (NAV_LOITER_TIME ในภารกิจจริง)
      if (st.hold > 0) {
        const left = st.hold - (TICK_MS / 1000) * rate;
        ref.current = { ...st, hold: Math.max(0, left) };
        return;
      }

      if (st.leg >= route.length - 1) {
        setIsSimulating(false);
        setSimDone(true);
        return;
      }

      const from = route[st.leg];
      const to = route[st.leg + 1];
      const { seconds, dHoriz } = legSeconds(from, to, simSpeed);

      // ขาที่ยาว 0 ทั้งสองแกน — ข้ามไปเลย ไม่งั้นหารด้วยศูนย์แล้ววนอยู่กับที่
      if (seconds <= 0) {
        ref.current = { ...st, leg: st.leg + 1, t: 0 };
        setSimIndex(st.leg + 1);
        return;
      }

      const t = Math.min(1, st.t + (TICK_MS / 1000) / seconds);

      // ทิศหัวโดรน — ขาที่ขยับแต่แนวดิ่ง (ไต่ขึ้น/ลงจอด) ไม่มีทิศ ให้คงของเดิม
      const heading = dHoriz > 0.05
        ? turf.bearing(turf.point([from.lng, from.lat]), turf.point([to.lng, to.lat]))
        : st.heading;

      let pos;
      if (dHoriz > 0.05) {
        const moved = turf.destination(
          turf.point([from.lng, from.lat]), (dHoriz * t) / 1000, heading, { units: 'kilometers' }
        );
        pos = [moved.geometry.coordinates[1], moved.geometry.coordinates[0]];
      } else {
        pos = [to.lat, to.lng];
      }

      setSimPosition(pos);
      setSimAlt(from.alt + (to.alt - from.alt) * t);
      setSimHeading(heading);
      setSimPhase(to.phase);

      if (t >= 1) {
        ref.current = { leg: st.leg + 1, t: 0, heading, hold: to.holdSec || 0 };
        setSimIndex(st.leg + 1);
      } else {
        ref.current = { ...st, t, heading };
      }
    }, TICK_MS);

    return () => clearInterval(timer);
    // simPosition อยู่นอก deps โดยตั้งใจ — ถ้าใส่เข้าไป interval จะถูกสร้างใหม่
    // ทุก tick (เพราะทุก tick เปลี่ยนตำแหน่ง) แล้วการจำลองจะกระตุก
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSimulating, simSpeed, route]);

  const total = Math.max(1, (route?.length ?? 1) - 1);
  const progress = Math.min(1, simIndex / total);

  return {
    isSimulating,
    setIsSimulating,
    /** กำลังลอยนิ่งรออยู่ตรงจุดหนึ่ง (ไม่ใช่หยุดค้าง) */
    isHolding: (ref.current.hold || 0) > 0,
    simSpeed,
    setSimSpeed,
    simIndex,
    simPosition,
    simHeading,
    /** ความสูงในหน่วยเดียวกับแผน (AMSL ถ้าเลือกเฟรม AMSL) */
    simAlt,
    /** ความสูงเหนือพื้น — ตัวเลขที่คนใช้ตัดสินว่าโดรนอยู่สูงแค่ไหน */
    simAltAgl: simAlt - (Number.isFinite(groundAlt) ? groundAlt : 0),
    /** พื้นอยู่ที่ระดับไหน (0 = เฟรมที่นับจากพื้นอยู่แล้ว) */
    groundAlt: Number.isFinite(groundAlt) ? groundAlt : 0,
    simPhase,
    simDone,
    progress,
    legCount: total,
    reset,
  };
}

export default useSimulation;
