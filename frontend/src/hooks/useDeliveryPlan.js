// ==========================================
// สถานะของภารกิจส่งของ
// ==========================================
//
// แยกจาก useMissionPlan เพราะเป็นงานคนละชนิด
// ---------------------------------------
// useMissionPlan สร้างเส้นทางจาก "รูปทรง" (พื้นที่/เส้น) แล้วคำนวณ waypoint
// ให้เอง ผู้ใช้ไม่ได้กำหนดจุดทีละจุด
//
// งานส่งของกลับกัน: จุดส่งคือข้อมูลต้นทาง ผู้ใช้ปักเอง แก้เอง เรียงเอง
// แต่ละจุดมีข้อมูลติดตัว (ชื่อบ้าน น้ำหนัก ความสูงปล่อย) และมีสถานะว่าส่งแล้วยัง
//
// ถ้ายัดเข้าไปใน useMissionPlan จะกลายเป็น hook ที่มีสองโหมดซึ่งแชร์ state
// กันครึ่ง ๆ กลาง ๆ — แบบที่พอแก้อะไรฝั่งหนึ่งแล้วอีกฝั่งพังโดยไม่รู้ตัว
import { useCallback, useMemo, useState } from 'react';

import { DRONE_DEFAULTS } from '../config';
import {
  DELIVERY_DEFAULTS, buildDeliveryItems, checkDelivery, deliveryRoute,
  deliverySimNodes, deliveryStopTime, deliverySummary, makeStop, optimizeStopOrder,
} from '../lib/delivery';
import { buildSimRoute, simGroundAlt } from '../lib/simRoute';
import { estimateMissionTime } from '../lib/missionTime';
import { checkReturnPath, returnPathStats } from '../lib/returnPath';
import { ALT_FRAMES } from '../config';

/** ระยะจากฐานที่ยังถือว่าคุมได้ (เมตร) — เกินนี้เตือน */
export const DELIVERY_MAX_RANGE_M = 2000;

export function useDeliveryPlan(options = {}) {
  // ---- จุดส่ง ----
  const [stops, setStops] = useState([]);
  const [selectedId, setSelectedId] = useState(null);

  // ---- ค่าของภารกิจ ----
  const [cruiseAlt, setCruiseAlt] = useState(DELIVERY_DEFAULTS.cruiseAlt);
  const [takeoffAlt, setTakeoffAlt] = useState(DRONE_DEFAULTS.takeoffAlt);
  const [autoTakeoff, setAutoTakeoff] = useState(true);
  const [altFrameId, setAltFrameId] = useState(DRONE_DEFAULTS.altFrame);
  const [missionSpeed, setMissionSpeed] = useState('');

  // ---- วิธีปล่อยของ ----
  const [releaseMode, setReleaseMode] = useState(DELIVERY_DEFAULTS.releaseMode);
  const [servoChannel, setServoChannel] = useState(DELIVERY_DEFAULTS.servoChannel);
  const [servoOpenPwm, setServoOpenPwm] = useState(DELIVERY_DEFAULTS.servoOpenPwm);
  const [servoShutPwm, setServoShutPwm] = useState(DELIVERY_DEFAULTS.servoShutPwm);
  const [gripperId, setGripperId] = useState(DELIVERY_DEFAULTS.gripperId);
  const [placeMaxDescentM, setPlaceMaxDescentM] = useState(DELIVERY_DEFAULTS.placeMaxDescentM);
  const [afterSec, setAfterSec] = useState(DELIVERY_DEFAULTS.afterSec);
  const [landWaitSec, setLandWaitSec] = useState(DELIVERY_DEFAULTS.landWaitSec);

  // ---- จบภารกิจ: กลับฐาน / กลับตามเส้นทาง + ลงที่สถานี ----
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

  // ---- แก้ไขจุดส่ง ----

  const addStop = useCallback((lat, lng, over = {}) => {
    const stop = makeStop(lat, lng, over);
    setStops((prev) => [...prev, stop]);
    setSelectedId(stop.id);
    return stop;
  }, []);

  const updateStop = useCallback((id, patch) => {
    setStops((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }, []);

  const removeStop = useCallback((id) => {
    setStops((prev) => prev.filter((s) => s.id !== id));
    setSelectedId((cur) => (cur === id ? null : cur));
  }, []);

  /** สลับจุดกับเพื่อนบ้าน — ใช้ทำปุ่มเลื่อนขึ้น/ลงในลิสต์ */
  const moveStop = useCallback((id, dir) => {
    setStops((prev) => {
      const i = prev.findIndex((s) => s.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }, []);

  /** ทำเครื่องหมายว่าส่งแล้ว — จุดที่ส่งแล้วจะไม่ถูกใส่ในภารกิจรอบต่อไป */
  const toggleDone = useCallback((id) => {
    setStops((prev) => prev.map((s) => (s.id === id ? { ...s, done: !s.done } : s)));
  }, []);

  const optimizeOrder = useCallback(() => {
    setStops((prev) => {
      // จุดที่ส่งแล้วไม่ต้องเข้าการจัดลำดับ แต่ต้องไม่หายไปจากลิสต์
      const pending = prev.filter((s) => !s.done);
      const done = prev.filter((s) => s.done);
      return [...optimizeStopOrder(pending, home), ...done];
    });
  }, [home]);

  const clearStops = useCallback(() => {
    setStops([]);
    setSelectedId(null);
  }, []);

  /** ล้างสถานะ "ส่งแล้ว" ทั้งหมด สำหรับเริ่มรอบใหม่ด้วยจุดเดิม */
  const resetDone = useCallback(() => {
    setStops((prev) => prev.map((s) => ({ ...s, done: false })));
  }, []);

  // ---- ค่าที่ส่งต่อให้ตัวสร้างภารกิจกับตัวตรวจ ----
  const buildOpts = useMemo(() => ({
    home,
    homeAlt: options.homeAlt ?? 0,
    frame: altFrame.value,
    autoTakeoff,
    takeoffAlt: Number(takeoffAlt) || DRONE_DEFAULTS.takeoffAlt,
    cruiseAlt: Number(cruiseAlt) || DELIVERY_DEFAULTS.cruiseAlt,
    missionSpeed: missionSpeed !== '' && Number(missionSpeed) > 0 ? Number(missionSpeed) : null,
    releaseMode,
    servoChannel: Number(servoChannel),
    servoOpenPwm: Number(servoOpenPwm),
    servoShutPwm: Number(servoShutPwm),
    gripperId: Number(gripperId),
    placeMaxDescentM: Number(placeMaxDescentM),
    afterSec: Number(afterSec),
    landWaitSec: Number(landWaitSec),
    endAction,
    returnPath,
    returnAlt: Number(returnAlt),
    station: stationPoint,
    stationHoverAlt: Number(stationHoverAlt),
    stationHoverSec: Number(stationHoverSec),
  }), [home, options.homeAlt, altFrame, autoTakeoff, takeoffAlt, cruiseAlt, missionSpeed,
    releaseMode, servoChannel, servoOpenPwm, servoShutPwm, gripperId, placeMaxDescentM,
    afterSec, landWaitSec, endAction, returnPath, returnAlt, stationPoint,
    stationHoverAlt, stationHoverSec]);

  const buildItems = useCallback(
    (liveHome) => buildDeliveryItems(stops, {
      ...buildOpts,
      home: liveHome && liveHome.lat ? [liveHome.lat, liveHome.lng] : buildOpts.home,
      homeAlt: liveHome?.alt ?? buildOpts.homeAlt,
    }),
    [stops, buildOpts]
  );

  const pending = useMemo(() => stops.filter((s) => !s.done), [stops]);

  const route = useMemo(() => deliveryRoute(stops, buildOpts), [stops, buildOpts]);

  const summary = useMemo(() => deliverySummary(stops, buildOpts), [stops, buildOpts]);

  /*
    ด่านตรวจเส้นทางกลับฐาน — ชุดเดียวกับหน้าวางแผน

    ไม่ส่ง obstacles เข้าไปเพราะหน้าส่งของไม่มีการวาดเขตห้ามบิน  จุดส่งคือ
    ที่ที่ต้องไปให้ถึง ไม่ใช่ที่ที่ต้องอ้อม  ด่านที่เหลือ (ลืมปักจุดลงจอด ·
    ปลายเส้นไม่ถึงสถานี) ยังใช้ได้เต็มที่
  */
  /** จุดส่งสุดท้ายที่ยังไม่ได้ส่ง = จุดที่เส้นทางกลับเริ่มจริง */
  const missionEnd = useMemo(() => {
    const left = stops.filter((s) => !s.done);
    const last = left[left.length - 1];
    return last ? [last.lat, last.lng] : null;
  }, [stops]);

  const returnCheck = useMemo(
    () => checkReturnPath({ endAction, returnPath, station: stationPoint, missionEnd }),
    [endAction, returnPath, stationPoint, missionEnd]
  );

  const returnStats = useMemo(
    () => returnPathStats(returnPath, stationPoint, missionEnd),
    [returnPath, stationPoint, missionEnd]
  );

  /*
    เส้นทางสำหรับการจำลอง

    ใช้ deliverySimNodes แทนการปล่อยให้ buildSimRoute เดาจากพิกัดล้วน
    เพราะท่าบินของงานส่งของไม่ใช่ "บินตรงจากจุดหนึ่งไปอีกจุดที่ความสูงเดียว"
    ทุกจุดต้องลดระดับลงไปปล่อยของแล้วไต่กลับขึ้น ซึ่งเป็นช่วงที่กินเวลา
    มากที่สุดและเป็นสิ่งที่คนกดจำลองอยากเห็นที่สุด
  */
  const simRoute = useMemo(() => buildSimRoute({
    missionNodes: deliverySimNodes(stops, buildOpts),
    autoTakeoff,
    takeoffAlt: Number(takeoffAlt) || DRONE_DEFAULTS.takeoffAlt,
    endAction,
    returnPath,
    returnAlt: Number(returnAlt),
    station: stationPoint,
    stationHoverAlt: Number(stationHoverAlt),
    stationHoverSec: Number(stationHoverSec),
    home,
    rtlAlt: options.profile?.rtlAlt ?? 15,
    // เฟรม AMSL: พื้นไม่ได้อยู่ที่ 0 — ถ้าไม่บอก ตัวจำลองจะไต่ขึ้นจาก
    // ระดับน้ำทะเลและร่วงลงไปถึงระดับน้ำทะเลตอนจบ
    groundAlt: simGroundAlt(altFrameId, options.homeAlt),
  }), [stops, buildOpts, autoTakeoff, takeoffAlt, endAction, returnPath, returnAlt,
    stationPoint, stationHoverAlt, stationHoverSec, home, options.profile?.rtlAlt,
    altFrameId, options.homeAlt]);

  const check = useMemo(
    () => checkDelivery(stops, buildOpts, {
      minAlt: DRONE_DEFAULTS.minAlt,
      maxRangeM: DELIVERY_MAX_RANGE_M,
    }),
    [stops, buildOpts]
  );

  /**
   * เวลาบินทั้งภารกิจ
   *
   * เอาเวลาบินระหว่างจุด (จากตัวประมาณเดิม ซึ่งคิดเรื่องเร่ง/ชะลอตรงมุมให้แล้ว)
   * บวกกับเวลาที่ "อยู่ที่จุดส่ง" ซึ่งของงานส่งของเป็นสัดส่วนใหญ่กว่าที่คนคาด
   */
  const est = useMemo(() => {
    const flight = estimateMissionTime(route, options.params, {
      altitudes: Number(cruiseAlt) || DELIVERY_DEFAULTS.cruiseAlt,
      takeoffAlt: autoTakeoff ? Number(takeoffAlt) : 0,
      endAction,
      returnPath,
      returnAlt: Number(returnAlt) || null,
      station: stationPoint,
      stationHoverAlt: Number(stationHoverAlt) || null,
      stationHoverSec: Number(stationHoverSec) || 0,
    });
    const stopSeconds = deliveryStopTime(stops, buildOpts, options.profile || {});
    return {
      ...flight,
      stopSeconds,
      seconds: flight.seconds + stopSeconds,
      usable: flight.usable || pending.length > 0,
    };
  }, [route, options.params, options.profile, cruiseAlt, autoTakeoff, takeoffAlt,
    endAction, returnPath, returnAlt, stationPoint, stationHoverAlt, stationHoverSec,
    stops, buildOpts, pending.length]);

  /** ค่าทั้งชุดสำหรับบันทึกลงไฟล์/เซิร์ฟเวอร์ */
  const payload = useCallback(() => ({
    stops,
    cruiseAlt: Number(cruiseAlt),
    takeoffAlt: Number(takeoffAlt),
    autoTakeoff,
    frame: altFrameId,
    missionSpeed,
    releaseMode,
    servoChannel: Number(servoChannel),
    servoOpenPwm: Number(servoOpenPwm),
    servoShutPwm: Number(servoShutPwm),
    gripperId: Number(gripperId),
    placeMaxDescentM: Number(placeMaxDescentM),
    afterSec: Number(afterSec),
    landWaitSec: Number(landWaitSec),
    endAction,
    returnPath,
    stationPoint,
    returnAlt: Number(returnAlt),
    stationHoverAlt: Number(stationHoverAlt),
    stationHoverSec: Number(stationHoverSec),
  }), [stops, cruiseAlt, takeoffAlt, autoTakeoff, altFrameId, missionSpeed, releaseMode,
    servoChannel, servoOpenPwm, servoShutPwm, gripperId, placeMaxDescentM, afterSec,
    landWaitSec, endAction, returnPath, stationPoint, returnAlt, stationHoverAlt,
    stationHoverSec]);

  /**
   * โหลดค่าที่บันทึกไว้กลับเข้ามา
   *
   * ทุกค่าต้องเช็คชนิดก่อนตั้ง เพราะไฟล์อาจมาจากรุ่นก่อนที่ยังไม่มีคีย์นั้น
   * หรือถูกแก้ด้วยมือ  ถ้าปล่อยให้ undefined เข้าไปเป็นค่าความสูง จะได้ NaN
   * แล้วภารกิจที่สร้างออกมามีความสูงเป็น NaN ซึ่งบอร์ดตีความเป็น 0 = พื้นดิน
   */
  const load = useCallback((data) => {
    if (!data || typeof data !== 'object') return;
    if (Array.isArray(data.stops)) {
      setStops(data.stops
        .filter((s) => s && Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lng)))
        .map((s) => makeStop(Number(s.lat), Number(s.lng), {
          id: s.id || undefined,
          label: typeof s.label === 'string' ? s.label : '',
          note: typeof s.note === 'string' ? s.note : '',
          dropAlt: Number.isFinite(Number(s.dropAlt)) ? Number(s.dropAlt) : DELIVERY_DEFAULTS.dropAlt,
          settleSec: Number.isFinite(Number(s.settleSec)) ? Number(s.settleSec) : DELIVERY_DEFAULTS.settleSec,
          weightKg: s.weightKg ?? '',
          done: !!s.done,
        })));
    }
    const setNum = (v, fn) => { if (Number.isFinite(Number(v))) fn(Number(v)); };
    setNum(data.cruiseAlt, setCruiseAlt);
    setNum(data.takeoffAlt, setTakeoffAlt);
    setNum(data.servoChannel, setServoChannel);
    setNum(data.servoOpenPwm, setServoOpenPwm);
    setNum(data.servoShutPwm, setServoShutPwm);
    setNum(data.gripperId, setGripperId);
    setNum(data.placeMaxDescentM, setPlaceMaxDescentM);
    setNum(data.afterSec, setAfterSec);
    setNum(data.landWaitSec, setLandWaitSec);
    setNum(data.returnAlt, setReturnAlt);
    setNum(data.stationHoverAlt, setStationHoverAlt);
    setNum(data.stationHoverSec, setStationHoverSec);
    if (typeof data.autoTakeoff === 'boolean') setAutoTakeoff(data.autoTakeoff);
    if (typeof data.frame === 'string') setAltFrameId(data.frame);
    if (typeof data.releaseMode === 'string') setReleaseMode(data.releaseMode);
    if (typeof data.endAction === 'string') setEndAction(data.endAction);
    if (data.missionSpeed !== undefined) setMissionSpeed(String(data.missionSpeed ?? ''));
    if (Array.isArray(data.returnPath)) setReturnPath(data.returnPath);
    setStationPoint(Array.isArray(data.stationPoint) ? data.stationPoint : null);
  }, []);

  return {
    // จุดส่ง
    stops, setStops, pending,
    selectedId, setSelectedId,
    addStop, updateStop, removeStop, moveStop, toggleDone,
    optimizeOrder, clearStops, resetDone,

    // ค่าภารกิจ
    cruiseAlt, setCruiseAlt,
    takeoffAlt, setTakeoffAlt,
    autoTakeoff, setAutoTakeoff,
    altFrameId, setAltFrameId, altFrame,
    missionSpeed, setMissionSpeed,

    // วิธีปล่อยของ
    releaseMode, setReleaseMode,
    servoChannel, setServoChannel,
    servoOpenPwm, setServoOpenPwm,
    servoShutPwm, setServoShutPwm,
    gripperId, setGripperId,
    placeMaxDescentM, setPlaceMaxDescentM,
    afterSec, setAfterSec,
    landWaitSec, setLandWaitSec,

    // จบภารกิจ
    endAction, setEndAction,
    returnPath, setReturnPath,
    stationPoint, setStationPoint,
    returnAlt, setReturnAlt,
    stationHoverAlt, setStationHoverAlt,
    stationHoverSec, setStationHoverSec,

    returnCheck, returnStats, missionEnd, simRoute,
    // ระดับพื้นของเฟรมที่เลือก — หน้าเว็บใช้แปลงความสูงจำลองเป็น "เหนือพื้น"
    simGround: simGroundAlt(altFrameId, options.homeAlt),

    // ผลลัพธ์
    route, summary, check, est,
    buildItems, payload, load,
  };
}

export default useDeliveryPlan;
