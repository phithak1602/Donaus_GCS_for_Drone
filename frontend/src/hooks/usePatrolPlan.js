// ==========================================
// สถานะของภารกิจลาดตระเวน
// ==========================================
//
// ทำไมรูปร่างของ state ถึงหน้าตาเหมือน useMissionPlan บางส่วน
// -------------------------------------------------------
// หน้านี้ใช้ useShapeDrawing ตัวเดียวกับหน้าวางแผนการบิน เพื่อให้ได้เครื่องมือ
// วาดเส้น ลากแก้จุด ป้ายบอกระยะ และการปักจุดลงจอด มาทั้งชุดโดยไม่ต้องเขียนใหม่
//
// useShapeDrawing อ่าน field ชุดหนึ่งจาก object ที่ส่งเข้าไป (savedLine ·
// savedPolygon · obstacles · returnPath · stationPoint)  hook นี้จึงต้องมี
// ครบชุดนั้น  ตัวที่หน้าลาดตระเวนไม่ได้ใช้ (พื้นที่ · เขตห้ามบิน) ใส่เป็น
// ค่าคงที่ว่างไว้ — ถูกกว่าการแตกสาขาใน useShapeDrawing ซึ่งจะทำให้โค้ด
// ที่หน้าวางแผนพึ่งพาอยู่เปราะขึ้นเพื่อหน้าที่ยังไม่ได้ใช้ของนั้นเลย
import { useCallback, useMemo, useState } from 'react';

import { ALT_FRAMES, DRONE_DEFAULTS } from '../config';
import {
  PATROL_DEFAULTS, buildPatrolItems, checkPatrolSchedule, nextPatrolAt,
  patrolDistance, patrolSchedule, patrolSimNodes,
} from '../lib/patrol';
import { buildSimRoute, simGroundAlt } from '../lib/simRoute';
import { checkReturnPath, returnPathStats } from '../lib/returnPath';
import { estimateMissionTime } from '../lib/missionTime';

/** ค่าคงที่ว่าง — ต้องอยู่นอกคอมโพเนนต์ ไม่งั้นสร้างใหม่ทุก render
    แล้ว useMemo/useCallback ที่อ้างถึงมันจะคำนวณใหม่ไม่จบ */
const NO_SHAPES = [];
const noop = () => {};

export function usePatrolPlan(options = {}) {
  // ---- เส้นทางลาดตระเวน ----
  const [savedLine, setSavedLine] = useState([]);

  // ---- การบิน ----
  const [cruiseAlt, setCruiseAlt] = useState(PATROL_DEFAULTS.cruiseAlt);
  const [takeoffAlt, setTakeoffAlt] = useState(PATROL_DEFAULTS.takeoffAlt);
  const [autoTakeoff, setAutoTakeoff] = useState(true);
  const [altFrameId, setAltFrameId] = useState(DRONE_DEFAULTS.altFrame);
  const [loiterSec, setLoiterSec] = useState(PATROL_DEFAULTS.loiterSec);
  const [missionSpeed, setMissionSpeed] = useState(PATROL_DEFAULTS.missionSpeed);

  // ---- ตารางเวลา ----
  const [startTime, setStartTime] = useState(PATROL_DEFAULTS.startTime);
  const [endTime, setEndTime] = useState(PATROL_DEFAULTS.endTime);
  const [intervalMin, setIntervalMin] = useState(PATROL_DEFAULTS.intervalMin);

  // ---- จบภารกิจ (ชุดเดียวกับอีกสองหน้า) ----
  const [endAction, setEndAction] = useState('rtl');
  const [returnPath, setReturnPath] = useState([]);
  const [stationPoint, setStationPoint] = useState(null);
  const [returnAlt, setReturnAlt] = useState(DRONE_DEFAULTS.returnAlt);
  const [stationHoverAlt, setStationHoverAlt] = useState(DRONE_DEFAULTS.stationHoverAlt);
  const [stationHoverSec, setStationHoverSec] = useState(DRONE_DEFAULTS.stationHoverSec);

  const altFrame = useMemo(
    () => ALT_FRAMES.find((f) => f.id === altFrameId) || ALT_FRAMES[0],
    [altFrameId]
  );

  const home = options.home ?? null;

  /** จุดสุดท้ายของเส้นทาง = จุดที่เส้นทางกลับฐานเริ่มจริง */
  const missionEnd = useMemo(
    () => (savedLine.length > 0 ? savedLine[savedLine.length - 1] : null),
    [savedLine]
  );

  const distance = useMemo(() => patrolDistance(savedLine), [savedLine]);

  // ---- ค่าที่ส่งต่อให้ตัวสร้างภารกิจ ----
  const buildOpts = useMemo(() => ({
    home,
    homeAlt: options.homeAlt ?? 0,
    frame: altFrame.value,
    autoTakeoff,
    takeoffAlt: Number(takeoffAlt) || PATROL_DEFAULTS.takeoffAlt,
    cruiseAlt: Number(cruiseAlt) || PATROL_DEFAULTS.cruiseAlt,
    loiterSec: Number(loiterSec) || 0,
    missionSpeed: missionSpeed !== '' && Number(missionSpeed) > 0 ? Number(missionSpeed) : null,
    endAction,
    returnPath,
    returnAlt: Number(returnAlt),
    station: stationPoint,
    stationHoverAlt: Number(stationHoverAlt),
    stationHoverSec: Number(stationHoverSec),
  }), [home, options.homeAlt, altFrame, autoTakeoff, takeoffAlt, cruiseAlt, loiterSec,
    missionSpeed, endAction, returnPath, returnAlt, stationPoint, stationHoverAlt,
    stationHoverSec]);

  const buildItems = useCallback(
    (liveHome) => buildPatrolItems(savedLine, {
      ...buildOpts,
      home: liveHome && liveHome.lat ? [liveHome.lat, liveHome.lng] : buildOpts.home,
      homeAlt: liveHome?.alt ?? buildOpts.homeAlt,
    }),
    [savedLine, buildOpts]
  );

  /**
   * เวลาบินหนึ่งรอบ
   *
   * ต้องรวมเวลาที่ลอยดูตรงจุดตรวจด้วย ไม่งั้นตารางเวลาจะคำนวณจากเวลาที่
   * น้อยกว่าจริง แล้วสรุปว่ารอบถี่ขนาดนี้ทันทั้งที่ไม่ทัน
   */
  const est = useMemo(() => {
    const flight = estimateMissionTime(savedLine, options.params, {
      altitudes: Number(cruiseAlt) || PATROL_DEFAULTS.cruiseAlt,
      takeoffAlt: autoTakeoff ? Number(takeoffAlt) : 0,
      endAction,
      returnPath,
      returnAlt: Number(returnAlt) || null,
      station: stationPoint,
      stationHoverAlt: Number(stationHoverAlt) || null,
      stationHoverSec: Number(stationHoverSec) || 0,
    });
    const holdSeconds = savedLine.length * Math.max(0, Number(loiterSec) || 0);
    return { ...flight, holdSeconds, seconds: flight.seconds + holdSeconds };
  }, [savedLine, options.params, cruiseAlt, autoTakeoff, takeoffAlt, endAction,
    returnPath, returnAlt, stationPoint, stationHoverAlt, stationHoverSec, loiterSec]);

  // ---- ตารางเวลา ----
  const sched = useMemo(
    () => ({ startTime, endTime, intervalMin }),
    [startTime, endTime, intervalMin]
  );

  const schedule = useMemo(() => patrolSchedule(sched, est.seconds), [sched, est.seconds]);

  const scheduleCheck = useMemo(
    () => checkPatrolSchedule(sched, est.seconds, DRONE_DEFAULTS.flightTimeMin),
    [sched, est.seconds]
  );

  /**
   * รอบต่อไปออกกี่โมง
   *
   * รับเวลาปัจจุบันเข้ามาเป็นพารามิเตอร์ แทนที่จะเรียก new Date() ข้างใน
   * เพื่อให้หน้าจอคุมจังหวะอัปเดตเองได้ (เดินนาฬิกาวินาทีละครั้ง) และเพื่อให้
   * เทสต์ป้อนเวลาสมมติเข้ามาตรวจได้โดยไม่ต้องรอเวลาจริง
   */
  const nextRun = useCallback(
    (now) => nextPatrolAt(now, schedule.startMin, schedule.endMin, schedule.interval),
    [schedule.startMin, schedule.endMin, schedule.interval]
  );

  /*
    เส้นทางสำหรับการจำลอง

    จุดตรวจทุกจุดมีเวลา "ลอยดู" ติดมาด้วย ซึ่งต้องเห็นในการจำลอง —
    ตั้งลอยดูจุดละ 20 วินาทีกับ 12 จุด คือ 4 นาทีที่โดรนไม่ขยับเลย
    ถ้าไม่แสดง คนดูจะคิดว่ารอบหนึ่งเร็วกว่าที่เป็นจริงมาก
  */
  const simRoute = useMemo(() => buildSimRoute({
    missionNodes: patrolSimNodes(savedLine, { cruiseAlt, loiterSec }),
    autoTakeoff,
    takeoffAlt: Number(takeoffAlt) || PATROL_DEFAULTS.takeoffAlt,
    endAction,
    returnPath,
    returnAlt: Number(returnAlt),
    station: stationPoint,
    stationHoverAlt: Number(stationHoverAlt),
    stationHoverSec: Number(stationHoverSec),
    home,
    rtlAlt: options.profile?.rtlAlt ?? 15,
    // เฟรม AMSL: พื้นไม่ได้อยู่ที่ 0 (ดูคอมเมนต์ใน simGroundAlt)
    groundAlt: simGroundAlt(altFrameId, options.homeAlt),
  }), [savedLine, cruiseAlt, loiterSec, autoTakeoff, takeoffAlt, endAction, returnPath,
    returnAlt, stationPoint, stationHoverAlt, stationHoverSec, home, options.profile?.rtlAlt,
    altFrameId, options.homeAlt]);

  const returnCheck = useMemo(
    () => checkReturnPath({ endAction, returnPath, station: stationPoint, missionEnd }),
    [endAction, returnPath, stationPoint, missionEnd]
  );

  const returnStats = useMemo(
    () => returnPathStats(returnPath, stationPoint, missionEnd),
    [returnPath, stationPoint, missionEnd]
  );

  const clearAll = useCallback(() => {
    setSavedLine([]);
    setReturnPath([]);
    setStationPoint(null);
  }, []);

  /** ค่าทั้งชุดสำหรับบันทึกลงเซิร์ฟเวอร์ */
  const payload = useCallback(() => ({
    savedLine,
    cruiseAlt: Number(cruiseAlt),
    takeoffAlt: Number(takeoffAlt),
    autoTakeoff,
    frame: altFrameId,
    loiterSec: Number(loiterSec),
    missionSpeed,
    startTime,
    endTime,
    intervalMin: Number(intervalMin),
    endAction,
    returnPath,
    stationPoint,
    returnAlt: Number(returnAlt),
    stationHoverAlt: Number(stationHoverAlt),
    stationHoverSec: Number(stationHoverSec),
  }), [savedLine, cruiseAlt, takeoffAlt, autoTakeoff, altFrameId, loiterSec, missionSpeed,
    startTime, endTime, intervalMin, endAction, returnPath, stationPoint, returnAlt,
    stationHoverAlt, stationHoverSec]);

  const load = useCallback((data) => {
    if (!data || typeof data !== 'object') return;
    if (Array.isArray(data.savedLine)) setSavedLine(data.savedLine);
    const setNum = (v, fn) => { if (Number.isFinite(Number(v))) fn(Number(v)); };
    setNum(data.cruiseAlt, setCruiseAlt);
    setNum(data.takeoffAlt, setTakeoffAlt);
    setNum(data.loiterSec, setLoiterSec);
    setNum(data.intervalMin, setIntervalMin);
    setNum(data.returnAlt, setReturnAlt);
    setNum(data.stationHoverAlt, setStationHoverAlt);
    setNum(data.stationHoverSec, setStationHoverSec);
    if (typeof data.startTime === 'string') setStartTime(data.startTime);
    if (typeof data.endTime === 'string') setEndTime(data.endTime);
    if (typeof data.autoTakeoff === 'boolean') setAutoTakeoff(data.autoTakeoff);
    if (typeof data.frame === 'string') setAltFrameId(data.frame);
    if (typeof data.endAction === 'string') setEndAction(data.endAction);
    if (data.missionSpeed !== undefined) setMissionSpeed(String(data.missionSpeed ?? ''));
    if (Array.isArray(data.returnPath)) setReturnPath(data.returnPath);
    setStationPoint(Array.isArray(data.stationPoint) ? data.stationPoint : null);
  }, []);

  return {
    // ---- field ที่ useShapeDrawing ต้องการ ----
    savedLine, setSavedLine,
    savedPolygon: NO_SHAPES, setSavedPolygon: noop,
    obstacles: NO_SHAPES, setObstacles: noop,
    returnPath, setReturnPath,
    stationPoint, setStationPoint,

    // ---- การบิน ----
    cruiseAlt, setCruiseAlt,
    takeoffAlt, setTakeoffAlt,
    autoTakeoff, setAutoTakeoff,
    altFrameId, setAltFrameId, altFrame,
    loiterSec, setLoiterSec,
    missionSpeed, setMissionSpeed,

    // ---- ตารางเวลา ----
    startTime, setStartTime,
    endTime, setEndTime,
    intervalMin, setIntervalMin,
    schedule, scheduleCheck, nextRun,

    // ---- จบภารกิจ ----
    endAction, setEndAction,
    returnAlt, setReturnAlt,
    stationHoverAlt, setStationHoverAlt,
    stationHoverSec, setStationHoverSec,
    returnCheck, returnStats, missionEnd,

    // ---- ผลลัพธ์ ----
    distance, est, simRoute, buildItems, payload, load, clearAll,
    // ระดับพื้นของเฟรมที่เลือก (ดู simGroundAlt)
    simGround: simGroundAlt(altFrameId, options.homeAlt),
  };
}

export default usePatrolPlan;
