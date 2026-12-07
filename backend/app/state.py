"""สถานะร่วมของทั้งระบบ (telemetry, การเชื่อมต่อ, สถานะภารกิจ)

เก็บไว้ที่เดียวเพื่อไม่ให้มี global กระจายอยู่ทั่วไฟล์เหมือนเวอร์ชันเดิม
"""
import collections
import json
import math
import os
import threading
import time

from .config import STATS_FILE

# --- การเชื่อมต่อ MAVLink ---
vehicle = None
vehicle_lock = threading.Lock()

# --- ผู้ใช้ที่ต่อ WebSocket อยู่ ---
connected_clients = set()

# --- ข้อมูล telemetry ที่ broadcast ออกไปทุก 200 ms ---
telemetry_data = {
    "mode": "UNKNOWN",
    "armed": False,
    "battery": 0,        # เปอร์เซ็นต์ที่บอร์ดคำนวณ (เชื่อได้ต่อเมื่อตั้ง BATT_CAPACITY แล้ว)
    "voltage": None,     # แรงดันแบต (โวลต์) — ตัวเลขที่นักบินโดรนใช้ตัดสินใจกลับฐาน
    "current": None,     # กระแสที่ดึงอยู่ (แอมป์)
    "speed": 0.0,        # ความเร็วเทียบพื้น (ม./วิ)
    "airspeed": 0.0,
    "climbRate": 0.0,    # อัตราไต่/ร่วง (ม./วิ) บวก = ขึ้น
    "throttle": 0,
    "heading": 0,
    "gpsStatus": "No Fix",
    "gps2Status": "No Fix",
    "sats": 0,
    "sats2": 0,
    "lat": 0,
    "lng": 0,
    # ตำแหน่งมาจากไหน: 'ekf' = ค่าที่ EKF รวม GPS ทุกตัวแล้ว (ถูกต้องที่สุด)
    #                  'gps1' = ค่าดิบจาก GPS ตัวที่ 1 (ใช้เมื่อไม่มี EKF)
    "posSource": None,
    "alt": 0.0,        # ความสูงจากจุดปล่อย (เมตร) — ค่าที่ภารกิจโดรนอ้างอิง
    "altAmsl": 0.0,    # ความสูงจากระดับน้ำทะเล (เมตร)
    "gpsHdop": None,      # HDOP ของ GPS1
    "gpsAccuracy": None,  # ความแม่นยำแนวราบ GPS1 (เมตร) — RTK Fix ควรได้ ~0.02
    "gps2Accuracy": None, # ความแม่นยำแนวราบ GPS2 (เมตร)
    "posAge": None,       # ตำแหน่งล่าสุดเก่าไปกี่วินาที
    "home": None,           # ตำแหน่ง HOME จริงจากบอร์ด ใช้เป็น seq 0 เหมือน Mission Planner
    "currentWaypoint": 0,
    "totalWaypoints": 0,
    "distanceToNext": 0,
    "estimatedTime": "0 นาที",
    "alerts": [],
    "missionProgress": {"type": None, "current": 0, "total": 0},
    "rtk_injected_bytes": 0,
    "usage_stats": {"distance_m": 0.0, "time_s": 0.0},
}

# --- สถานะโปรโตคอลภารกิจ ---
upload_items = []           # รายการ MissionItem ที่กำลังอัปโหลด (index = seq)
downloaded_items = []       # รายการที่ดาวน์โหลดมาจากโดรนล่าสุด
# ภารกิจที่เชื่อว่าอยู่ในโดรนตอนนี้ (index = seq) ใช้คำนวณระยะถึงจุดถัดไป/ETA
# เก็บเป็น dict ธรรมดา {"lat","lng"} เพื่อให้เธรด MAVLink อ่านได้เร็ว
active_mission_items = []
cancel_mission_flag = False
mission_events = {
    "ack": None,
    "requests": {},
    "items": {},
    "count": None,
}

# --- ตัวจัดการงานภารกิจ (อัปโหลด/ดาวน์โหลด) ---
#
# ต้องมีเพราะเดิมทั้งสองงานเป็น background task ลอย ๆ ที่ไม่มีใครถือไว้
# ทำให้ยกเลิกไม่ได้จริง และถ้ากดงานใหม่ทับ งานเก่าจะยังวิ่งอยู่เบื้องหลัง
mission_task = None         # asyncio.Task ของงานที่กำลังทำอยู่
mission_op = None           # 'upload' | 'download' | None
mission_epoch = 0           # เพิ่มทุกครั้งที่เริ่มงานใหม่/ยกเลิก งานเก่าที่ epoch ไม่ตรงต้องหยุดเอง

# --- ACK ของคำสั่ง / พารามิเตอร์ ---
command_acks = {}
param_values = {}
param_events = {}

# --- ความสามารถของบอร์ด (จาก AUTOPILOT_VERSION) ---
#
# Mission Planner เช็คบิต MISSION_INT ก่อนเลือกว่าจะส่งภารกิจด้วย
# MISSION_ITEM_INT หรือ MISSION_ITEM ตัวเก่า
#   mav_mission.cs -> upload() : bool use_int = (cs.capabilities & MISSION_INT) > 0
#
# None = ยังไม่รู้ (บอร์ดยังไม่ตอบ AUTOPILOT_VERSION)
# ต่างจาก 0 ซึ่งแปลว่า "ตอบแล้วและไม่รองรับอะไรเลย"
capabilities = None

# --- RTK ---
rtk_task = None

# เวลาที่อัปโหลดภารกิจจบล่าสุด — ใช้เว้นจังหวะก่อนดึงภารกิจกลับ
# (บอร์ดยังเขียนลงที่เก็บไม่เสร็จ ขอรายการตอนนั้นมันจะเงียบ)
last_upload_done_at = 0.0
rtk_running = False
rtcm_seq_id = 0
rtk_error = None          # สาเหตุที่เชื่อม RTK ไม่สำเร็จ ให้หน้าเว็บแสดง
base_station_serial = None
last_svin_ecef = None
current_base_position = None

alert_counter = 0

# ---------------------------------------------------------------------------
# บันทึกข้อความ MAVLink ดิบ (แท็บดีบักในหน้าตั้งค่า)
# ---------------------------------------------------------------------------
#
# ต่างจาก telemetry_data["alerts"] ตรงที่อันนั้นเป็น "ข้อความที่แปลให้คนอ่าน"
# (STATUSTEXT + ข้อความที่ระบบเราสร้างเอง) ส่วนอันนี้คือของดิบทุกแพ็กเก็ตที่
# บอร์ดส่งมา พร้อมชื่อฟิลด์ตามสเปก MAVLink ไม่แปลไม่ตีความ — ใช้ตอบคำถามว่า
# "บอร์ดกำลังทำอะไรอยู่" ซึ่งข้อความที่แปลแล้วตอบไม่ได้
#
# ขนาดวงแหวน: ลิงก์วิทยุ 57600 ส่งราว 15-25 แพ็กเก็ต/วินาที  600 ช่องจึงเก็บ
# ย้อนหลังได้ราวครึ่งนาที ซึ่งพอสำหรับดูว่าเกิดอะไรก่อนความผิดพลาดหนึ่งครั้ง
RAW_LOG_MAX = 600

raw_log = collections.deque(maxlen=RAW_LOG_MAX)
raw_log_lock = threading.Lock()
# id ที่เพิ่มขึ้นเรื่อย ๆ ไม่รีเซ็ต — หน้าเว็บใช้ถามว่า "ขอของที่ใหม่กว่า id นี้"
# ถ้าใช้ตำแหน่งใน deque แทน จะเพี้ยนทันทีที่ของเก่าถูกดันออก
raw_log_seq = 0
raw_log_enabled = True
# แพ็กเก็ตที่ถูกดันออกจากวงแหวนก่อนที่หน้าเว็บจะมาอ่านทัน
raw_log_dropped = 0
# ชนิดที่ไม่ต้องเก็บ (ผู้ใช้เลือกปิดเอง) — ATTITUDE/GLOBAL_POSITION_INT ที่มา
# หลาย Hz จะกินวงแหวนจนข้อความที่ต้องการดูจริงหายไปก่อนได้อ่าน
raw_log_mute = set()
# สถิติต่อชนิด: จำนวนที่เห็น + เวลาแรก/ล่าสุด ใช้คำนวณอัตราจริงเป็น Hz
# นับทุกชนิดรวมถึงที่ปิดเก็บไว้ ผู้ใช้จึงยังเห็นว่าชนิดที่ปิดไปมาถี่แค่ไหน
raw_rates = {}


def _raw_safe(value):
    """ทำให้ค่าของฟิลด์ MAVLink ส่งเป็น JSON ได้

    NaN / Infinity เป็นค่าที่เจอจริงในฟิลด์ของ ArduPilot (เช่น airspeed ตอน
    ไม่มีเซนเซอร์) และ json.dumps ของ Python เขียนออกเป็น NaN เปล่า ๆ ซึ่ง
    JSON.parse ของเบราว์เซอร์รับไม่ได้ — ทั้งคำขอจะพังทั้งก้อน
    จึงแปลงเป็นข้อความ เพื่อให้แท็บดีบักยังเห็นความจริงว่าฟิลด์นั้นเป็น NaN
    """
    if isinstance(value, bytes):
        return value.decode("utf-8", errors="replace").rstrip("\x00")
    if isinstance(value, float):
        if math.isnan(value):
            return "NaN"
        if math.isinf(value):
            return "Infinity" if value > 0 else "-Infinity"
        return value
    if isinstance(value, (list, tuple)):
        return [_raw_safe(v) for v in value]
    if isinstance(value, (int, bool, str)) or value is None:
        return value
    return str(value)


def record_raw(msg):
    """เก็บข้อความ MAVLink หนึ่งแพ็กเก็ตลงวงแหวน

    เรียกจากเธรด MAVLink ทุกแพ็กเก็ต จึงต้องถูกที่สุดเท่าที่ทำได้
    ถ้าปิดการเก็บไว้ ต้นทุนคือการเช็คบูลีนตัวเดียว
    """
    global raw_log_seq, raw_log_dropped

    if not raw_log_enabled:
        return
    try:
        mtype = msg.get_type()
    except Exception:
        return
    if mtype == "BAD_DATA":
        return

    now = time.time()
    r = raw_rates.get(mtype)
    if r is None:
        raw_rates[mtype] = {"n": 1, "t0": now, "last": now}
    else:
        r["n"] += 1
        r["last"] = now

    if mtype in raw_log_mute:
        return

    try:
        fields = {k: _raw_safe(v) for k, v in msg.to_dict().items() if k != "mavpackettype"}
    except Exception as e:  # pragma: no cover
        fields = {"_error": str(e)}

    with raw_log_lock:
        raw_log_seq += 1
        if len(raw_log) == raw_log.maxlen:
            raw_log_dropped += 1
        raw_log.append(
            {
                "id": raw_log_seq,
                "t": now,
                "type": mtype,
                "sys": msg.get_srcSystem(),
                "comp": msg.get_srcComponent(),
                "fields": fields,
            }
        )


def raw_snapshot(since=0, limit=300, types=None):
    """ของที่ใหม่กว่า id ที่ขอมา (เรียงจากเก่าไปใหม่)"""
    want = set(types) if types else None
    with raw_log_lock:
        rows = [r for r in raw_log if r["id"] > since and (want is None or r["type"] in want)]
        dropped = raw_log_dropped
        last_id = raw_log_seq
    if limit and len(rows) > limit:
        # ตัดของเก่าทิ้ง เอาของใหม่ไว้ — ตอนลิงก์แน่นผู้ใช้อยากเห็นปัจจุบัน
        rows = rows[-limit:]
    return rows, last_id, dropped


def raw_rate_table():
    """อัตราที่แต่ละชนิดเข้ามาจริง (Hz) เรียงจากถี่ไปห่าง"""
    out = []
    for mtype, r in raw_rates.items():
        span = max(0.001, r["last"] - r["t0"])
        out.append(
            {
                "type": mtype,
                "count": r["n"],
                # แพ็กเก็ตแรกไม่มีช่วงเวลาให้วัด รายงาน 0 ไว้ก่อนดีกว่าเดา
                "hz": round(r["n"] / span, 2) if r["n"] > 1 else 0.0,
                "last": round(r["last"], 3),
                "muted": mtype in raw_log_mute,
            }
        )
    out.sort(key=lambda x: (-x["count"], x["type"]))
    return out


def raw_clear():
    global raw_log_dropped
    with raw_log_lock:
        raw_log.clear()
        raw_log_dropped = 0
    raw_rates.clear()

# ---------------------------------------------------------------------------
# สถิติการใช้งาน
# ---------------------------------------------------------------------------
usage_stats = {
    "distance_m": 0.0,
    "time_s": 0.0,
    "last_lat": None,
    "last_lng": None,
    "last_time": None,
}

if os.path.exists(STATS_FILE):
    try:
        with open(STATS_FILE, "r", encoding="utf-8") as f:
            _saved = json.load(f)
            usage_stats["distance_m"] = _saved.get("distance_m", 0.0)
            usage_stats["time_s"] = _saved.get("time_s", 0.0)
    except Exception as e:  # pragma: no cover
        print(f"Error loading stats.json: {e}")


def save_stats():
    try:
        with open(STATS_FILE, "w", encoding="utf-8") as f:
            json.dump(
                {"distance_m": usage_stats["distance_m"], "time_s": usage_stats["time_s"]}, f
            )
    except Exception as e:  # pragma: no cover
        print(f"Error saving stats.json: {e}")


def haversine(lat1, lon1, lat2, lon2):
    """ระยะทางหน่วยเมตรระหว่างพิกัดสองจุด"""
    R = 6371000
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2
    )
    return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def add_alert(text, severity=4):
    """เพิ่มข้อความแจ้งเตือนเข้าคิวที่ frontend อ่านผ่าน WebSocket"""
    global alert_counter
    alert_counter += 1
    alerts = telemetry_data.setdefault("alerts", [])
    alerts.append(
        {
            "id": alert_counter,
            "timestamp": time.time(),
            "severity": severity,
            "text": text,
        }
    )
    if len(alerts) > 50:
        alerts.pop(0)
