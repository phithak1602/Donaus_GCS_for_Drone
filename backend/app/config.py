"""ค่าคงที่และพาธของระบบ"""
import os

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

MISSIONS_DIR = os.path.join(BASE_DIR, "missions")
WAYPOINT_DIR = os.path.join(BASE_DIR, "waypoint")
STATS_FILE = os.path.join(BASE_DIR, "stats.json")
FRONTEND_DIST = os.path.join(BASE_DIR, "..", "frontend", "dist")

for _d in (MISSIONS_DIR, WAYPOINT_DIR):
    os.makedirs(_d, exist_ok=True)

# ---------------------------------------------------------------------------
# ค่าที่ต้องตรงกับ Mission Planner
# ---------------------------------------------------------------------------
# MissionPlanner/GCSViews/FlightPlanner.cs -> saveWPs()
#   home.frame = MAV_FRAME.GLOBAL (0)  , home.id = MAV_CMD.WAYPOINT (16)
#   waypoint อื่น ๆ ใช้ frame จาก CMB_altmode ซึ่ง default = GLOBAL_RELATIVE_ALT (3)
MAV_FRAME_GLOBAL = 0
MAV_FRAME_GLOBAL_RELATIVE_ALT = 3
MAV_FRAME_GLOBAL_TERRAIN_ALT = 10
MAV_CMD_NAV_WAYPOINT = 16
MAV_CMD_NAV_TAKEOFF = 22
MAV_CMD_NAV_LAND = 21
MAV_CMD_NAV_RETURN_TO_LAUNCH = 20
MAV_CMD_NAV_LOITER_TIME = 19
# ArduCopter ลดระดับลงเองจนของแตะพื้นแล้วปล่อยกริปเปอร์ (ใช้ในภารกิจส่งของ)
MAV_CMD_NAV_PAYLOAD_PLACE = 94

# ---------------------------------------------------------------------------
# รัศมีถึงจุด (waypoint radius)
# ---------------------------------------------------------------------------
# ArduCopter 4.7 ใช้ WPNAV_RADIUS ซึ่งมีหน่วยเป็น "เซนติเมตร" (ค่าปริยาย 200 = 2 ม.)
# ต่างจาก Rover ที่ใช้ WP_RADIUS หน่วยเมตร  ทั้งระบบคุยกันด้วย "เมตร" เสมอ
# แล้วค่อยแปลงหน่วยตอนเขียนลงบอร์ดตามตารางนี้ที่เดียว
#
#   (ชื่อพารามิเตอร์, ตัวคูณจากเมตรเป็นหน่วยของพารามิเตอร์)
WP_RADIUS_PARAMS = (
    ("WPNAV_RADIUS", 100.0),   # Copter — เซนติเมตร
    ("WP_RADIUS", 1.0),        # Plane / Rover — เมตร (เผื่อบอร์ดเก่า)
)

# ชื่อที่ใช้ "อ่าน" ค่ากลับมา (เรียงตามลำดับความสำคัญ)
WP_RADIUS_PARAM_NAMES = tuple(name for name, _ in WP_RADIUS_PARAMS)

# ArduPilot เก็บภารกิจได้สูงสุดกี่รายการ (รวม HOME)
MAX_MISSION_ITEMS = 1312

# ความเร็วในการ broadcast telemetry (วินาที)
TELEMETRY_INTERVAL = 0.2

# ---------------------------------------------------------------------------
# พอร์ตของเซิร์ฟเวอร์ — ประกาศที่นี่ที่เดียว
# ---------------------------------------------------------------------------
# เดิมเลขพอร์ตถูกเขียนซ้ำไว้สามที่ (main.py · frontend/src/config.js · เทสต์ e2e)
# แล้วตอนย้ายจาก 8000 ไป 8001 มีแค่ main.py ที่ถูกแก้  ผลคือ
#   · โหมด dev (vite 5173) เรียก API ไปที่ 8000 ซึ่งไม่มีใครฟัง
#   · เทสต์ e2e สามชุดขึ้น "connection refused" ทุกครั้งจนถูกเข้าใจว่า
#     "ต้องรันเซิร์ฟเวอร์ก่อน" ทั้งที่รันแล้วก็ยังต่อไม่ได้
# ตั้งทับได้ด้วยตัวแปรสภาพแวดล้อม GCS_PORT เวลาต้องรันสองตัวพร้อมกัน
SERVER_PORT = int(os.environ.get("GCS_PORT", "8001") or 8001)

# ---------------------------------------------------------------------------
# ค่าเริ่มต้นด้านความสูงของโดรน (เมตร)
# ---------------------------------------------------------------------------
# ใช้เป็นค่าสำรองตอนที่ยังอ่านค่าจากบอร์ดไม่ได้ และใช้ตรวจความปลอดภัยฝั่ง
# เซิร์ฟเวอร์ก่อนอัปโหลด  หน้าเว็บมีค่าชุดเดียวกันนี้ใน frontend/src/config.js
DEFAULT_TAKEOFF_ALT_M = 10.0
DEFAULT_CRUISE_ALT_M = 30.0
# เพดานตามกฎการบินโดรนของไทย (CAAT): ห้ามเกิน 90 เมตรจากพื้น
MAX_LEGAL_ALT_M = 90.0


# ---------------------------------------------------------------------------
# คำสั่งที่ช่อง x/y เป็น "พิกัด" จริง ๆ
# ---------------------------------------------------------------------------
#
# MISSION_ITEM_INT เก็บ x/y เป็นจำนวนเต็ม  สำหรับคำสั่งนำทาง (NAV_*) ค่านั้นคือ
# ละติจูด/ลองจิจูดคูณ 1e7  แต่สำหรับคำสั่งสั่งงาน (DO_* · CONDITION_*) ช่องนี้
# ไม่ใช่พิกัด มันเป็นช่องว่างหรือพารามิเตอร์เพิ่ม ซึ่งต้องส่งค่าดิบไปตรง ๆ
#
# Mission Planner แยกสองกรณีนี้ด้วย attribute [hasLocation] บน enum MAV_CMD
#   mp_src/ExtLibs/Utilities/locationwp.cs -> isLocationCommand()
#   ขาส่ง : x = lat * 1e7 เฉพาะคำสั่งที่มีพิกัด  นอกนั้น x = ค่าดิบ
#   ขารับ : x = x * 1e-7 เฉพาะคำสั่งที่มีพิกัด  นอกนั้นใช้ค่าดิบ
#
# ภารกิจที่ระบบนี้สร้างเองตั้ง lat/lng ของคำสั่ง DO_* เป็น 0 อยู่แล้ว
# (0 × 1e7 ก็ยังเป็น 0) จึงไม่เคยเห็นผลต่าง  แต่จะเห็นทันทีเมื่อ
#   · นำเข้าไฟล์ .waypoints/.mission ที่สร้างจาก Mission Planner
#   · ดาวน์โหลดภารกิจที่อัปโหลดมาจากโปรแกรมอื่น
# ซึ่งค่าดิบจะถูกหารด้วย 1e7 จนกลายเป็นเลขจิ๋วที่ไม่มีความหมาย
MAV_CMD_NAV_LOITER_UNLIM = 17
MAV_CMD_NAV_LOITER_TURNS = 18
MAV_CMD_NAV_LOITER_TO_ALT = 31
MAV_CMD_NAV_SPLINE_WAYPOINT = 82
MAV_CMD_NAV_VTOL_TAKEOFF = 84
MAV_CMD_NAV_VTOL_LAND = 85
MAV_CMD_DO_SET_ROI = 201
MAV_CMD_DO_LAND_START = 189

LOCATION_COMMANDS = frozenset({
    MAV_CMD_NAV_WAYPOINT,          # 16
    MAV_CMD_NAV_LOITER_UNLIM,      # 17
    MAV_CMD_NAV_LOITER_TURNS,      # 18
    MAV_CMD_NAV_LOITER_TIME,       # 19
    MAV_CMD_NAV_LAND,              # 21
    MAV_CMD_NAV_TAKEOFF,           # 22
    MAV_CMD_NAV_LOITER_TO_ALT,     # 31
    MAV_CMD_NAV_SPLINE_WAYPOINT,   # 82
    MAV_CMD_NAV_VTOL_TAKEOFF,      # 84
    MAV_CMD_NAV_VTOL_LAND,         # 85
    MAV_CMD_NAV_PAYLOAD_PLACE,     # 94
    MAV_CMD_DO_LAND_START,         # 189
    MAV_CMD_DO_SET_ROI,            # 201
})


def is_location_command(command):
    """คำสั่งนี้ใช้ช่อง x/y เป็นพิกัดหรือไม่

    ตรงกับ isLocationCommand() ของ Mission Planner  คำสั่งที่ไม่รู้จักให้ถือว่า
    "เป็นพิกัด" ไว้ก่อน เหมือนที่ MP ทำใน catch — เพราะคำสั่งนำทางใหม่ ๆ ที่
    เรายังไม่รู้จักมักมีพิกัด ส่วนคำสั่ง DO_* ที่ไม่มีพิกัดตั้ง x/y เป็น 0 อยู่แล้ว
    เดาผิดทางนี้จึงไม่ทำให้ข้อมูลเสีย
    """
    try:
        cmd = int(command)
    except (TypeError, ValueError):
        return True
    if cmd in LOCATION_COMMANDS:
        return True
    # DO_* (176-250) กับ CONDITION_* (112-159) ไม่ใช้ x/y เป็นพิกัด
    if 112 <= cmd <= 159 or 176 <= cmd <= 250:
        return False
    return True
