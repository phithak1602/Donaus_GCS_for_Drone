"""โครงสร้างข้อมูลที่รับ/ส่งกับ frontend"""
from typing import List, Optional

from pydantic import BaseModel

from .config import (
    DEFAULT_CRUISE_ALT_M,
    MAV_CMD_NAV_WAYPOINT,
    MAV_FRAME_GLOBAL_RELATIVE_ALT,
)


class ConnectRequest(BaseModel):
    port: str
    baudrate: int


class ArmRequest(BaseModel):
    arm: bool


class ModeRequest(BaseModel):
    mode: str


class RelayRequest(BaseModel):
    pin: int
    state: int


class SystemRequest(BaseModel):
    command: str


class RtkConnectRequest(BaseModel):
    mode: str
    host: str = ""
    port: str = "2101"
    mountpoint: str = ""
    username: str = ""
    password: str = ""
    baudrate: int = 115200


class SurveyInRequest(BaseModel):
    targetAccuracy: float
    targetDuration: int


class FixedPositionRequest(BaseModel):
    """พิกัดคงที่ของเสา Base Station ที่ผู้ใช้กรอกเอง"""

    lat: float
    lng: float
    alt: float
    accuracy: float = 1.0  # ความแม่นยำที่ประกาศ (เมตร)


class WifiConnectRequest(BaseModel):
    ssid: str
    password: str


class MissionFileRequest(BaseModel):
    name: str
    savedPolygon: list = []
    savedLine: list = []
    obstacles: list = []
    generatedWaypoints: list = []
    # เส้นทางบินกลับฐานที่ผู้ใช้ลากเอง และพิกัดแท่นจอดจริง
    # ต้องเก็บคู่กับแผนบิน เพราะถ้าหายไปแล้วโหมด "กลับตามเส้นทาง" จะถอยไปใช้
    # RTL ซึ่งบินเส้นตรงผ่านสิ่งกีดขวางที่ผู้ใช้ตั้งใจอ้อมไว้
    returnPath: list = []
    stationPoint: Optional[list] = None
    # รายการส่งของ (จุดส่ง · วิธีปล่อยของ · ความสูง) — มีเฉพาะแผนที่มาจากหน้าส่งของ
    delivery: Optional[dict] = None
    # แผนลาดตระเวน (เส้นทาง · ตารางเวลา · ความสูง) — มีเฉพาะแผนจากหน้าลาดตระเวน
    patrol: Optional[dict] = None
    # ค่าความสูงทั้งชุดของแผนบิน (โหมด · ความสูงภารกิจ · บินขึ้น · จบภารกิจ ·
    # ความสูงที่กำหนดเองรายจุด)  ไฟล์แผนงานรุ่นเก่าจากระบบรถไม่มีคีย์นี้
    # จึงต้องเป็น Optional เพื่อให้เปิดของเดิมได้โดยไม่ error
    altitude: Optional[dict] = None


class Waypoint(BaseModel):
    """รูปแบบเดิม (พิกัดล้วน) — เก็บไว้เพื่อความเข้ากันได้ย้อนหลัง"""

    lat: float
    lng: float


class MissionItem(BaseModel):
    """หนึ่งรายการภารกิจ เทียบเท่า Locationwp ของ Mission Planner

    ฟิลด์และความหมายตรงกับ mavlink_mission_item_int_t ทุกตัว
    """

    seq: int = 0
    frame: int = MAV_FRAME_GLOBAL_RELATIVE_ALT
    command: int = MAV_CMD_NAV_WAYPOINT
    current: int = 0
    autocontinue: int = 1
    p1: float = 0.0
    p2: float = 0.0
    p3: float = 0.0
    p4: float = 0.0
    lat: float = 0.0
    lng: float = 0.0
    alt: float = 0.0


class MissionUploadRequest(BaseModel):
    """อัปโหลดภารกิจ

    ส่ง ``items`` (แนะนำ) เพื่อคุม frame / command / params เองได้ครบเหมือน
    Mission Planner  หรือส่ง ``waypoints`` แบบเดิมก็ได้ ระบบจะแปลงให้อัตโนมัติ
    """

    items: Optional[List[MissionItem]] = None
    waypoints: Optional[List[Waypoint]] = None

    # รัศมีถึงจุด หน่วย "เมตร" เสมอ — backend แปลงเป็นหน่วยของแต่ละเฟิร์มแวร์เอง
    # (Copter ใช้ WPNAV_RADIUS หน่วยเซนติเมตร)
    wpRadius: Optional[float] = None
    # ความสูงเริ่มต้นเมื่อแปลงจาก waypoints แบบเดิม (เมตร เทียบจุดปล่อย)
    # ต้องมากกว่า 0 สำหรับโดรน มิฉะนั้นด่านตรวจความสูงจะไม่ให้ผ่าน
    defaultAlt: float = DEFAULT_CRUISE_ALT_M
    # ยืนยันอัปโหลดทั้งที่ด่านตรวจความสูงไม่ผ่าน (ผู้ใช้กดยืนยันมาแล้ว)
    allowUnsafeAlt: bool = False


class ParamSetRequest(BaseModel):
    params: dict  # {"WP_RADIUS": 2.0, ...}


class ParamGetRequest(BaseModel):
    names: List[str]


class RawLogControlRequest(BaseModel):
    """ควบคุมการเก็บข้อความ MAVLink ดิบ (แท็บดีบักในหน้าตั้งค่า)

    ทุกช่องเป็น Optional เพื่อให้สั่งทีละอย่างได้ — ส่ง {"clear": true} มา
    ตัวเดียวต้องไม่ไปปิดการเก็บที่เปิดอยู่
    """

    enabled: Optional[bool] = None
    clear: bool = False
    # ชนิดที่ไม่ต้องเก็บลงวงแหวน (ยังนับอัตราให้ดูอยู่)
    mute: Optional[List[str]] = None
