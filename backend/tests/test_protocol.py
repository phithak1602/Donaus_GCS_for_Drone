"""ทดสอบโปรโตคอล MAVLink ด้วยรถจำลอง (ไม่ต้องต่อบอร์ดจริง)

รันด้วย:  python tests/test_protocol.py

ตรวจว่า
  1. รายการภารกิจที่ส่งออกไปตรงกับที่ Mission Planner ส่ง (frame/cmd/params/alt/seq)
  2. การอัปโหลดจบด้วย MISSION_ACK และไม่แตะพารามิเตอร์ถ้าไม่ได้สั่ง
  3. การดาวน์โหลดคืนค่าครบทุกฟิลด์
  4. การแบ่ง fragment ของ RTCM ตรงกับ InjectGpsData() ของ Mission Planner
  5. ตัวแยกแพ็กเก็ต RTCM3 ทำงานถูกต้องแม้มีขยะปน
"""
import asyncio
import io
import os
import sys

import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
# คอนโซล Windows ใช้ cp1252 พิมพ์ภาษาไทยแล้วตายตั้งแต่บรรทัดแรก
# เทสต์นี้จึงไม่เคยได้รันบนเครื่อง Windows เลย ทั้งที่เป็นตัวตรวจโปรโตคอลภารกิจ
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")

# Python 3.14 ขึ้นไป asyncio.get_event_loop() ไม่สร้าง loop ให้เองแล้ว
# (โยน RuntimeError: There is no current event loop) จึงสร้างและตั้งไว้ก่อน
# ทุกจุดข้างล่างที่เรียก get_event_loop() จะได้ loop ตัวเดียวกันนี้
asyncio.set_event_loop(asyncio.new_event_loop())

from pymavlink import mavutil  # noqa: E402

from app import mavlink_link, mission, rtk, state  # noqa: E402
from app.models import MissionItem  # noqa: E402

PASS = 0
FAIL = 0


def check(name, cond, detail=""):
    global PASS, FAIL
    if cond:
        PASS += 1
    else:
        FAIL += 1
        print(f"  x FAIL: {name} {detail}")


# ---------------------------------------------------------------------------
# รถจำลอง: บันทึกทุกข้อความที่ถูกส่งออกไป
# ---------------------------------------------------------------------------
class FakeMav:
    def __init__(self, log):
        self.log = log

    def __getattr__(self, name):
        def sender(*args, **kwargs):
            self.log.append((name, args, kwargs))
        return sender


class FakeVehicle:
    def __init__(self):
        self.sent = []
        self.mav = FakeMav(self.sent)
        self.target_system = 1
        self.target_component = 1

    def waypoint_clear_all_send(self):
        self.sent.append(("waypoint_clear_all_send", (), {}))

    def waypoint_count_send(self, count):
        self.sent.append(("waypoint_count_send", (count,), {}))

    def recv_match(self, **kwargs):
        return None

    def close(self):
        pass

    def calls(self, name):
        return [c for c in self.sent if c[0] == name]


def reset_state():
    state.vehicle = FakeVehicle()
    state.upload_items = []
    state.downloaded_items = []
    state.active_mission_items = []
    state.cancel_mission_flag = False
    state.mission_events = {"ack": None, "requests": {}, "items": {}, "count": None}
    state.param_values = {}
    state.param_events = {}
    state.rtcm_seq_id = 0
    state.mission_task = None
    state.mission_op = None
    state.mission_epoch = 0
    state.telemetry_data["alerts"] = []
    state.telemetry_data["missionProgress"] = {"type": None, "current": 0, "total": 0}
    return state.vehicle


# ---------------------------------------------------------------------------
print("=" * 74)
print("  ทดสอบโปรโตคอล MAVLink ด้วยรถจำลอง")
print("=" * 74)

# --- 1. รายการภารกิจที่ส่งออกไป -------------------------------------------
print("\n[1] รายการภารกิจที่ส่งให้บอร์ด")
v = reset_state()

items = [
    MissionItem(seq=0, frame=0, command=16, current=1, lat=18.8372903, lng=98.4529484, alt=327.92),
    MissionItem(seq=1, frame=3, command=16, lat=18.8112297, lng=98.4424238, alt=1.0),
    MissionItem(seq=2, frame=3, command=16, lat=18.8121286, lng=98.4425809, alt=1.0),
    MissionItem(seq=3, frame=3, command=20, lat=0.0, lng=0.0, alt=0.0),
]
state.upload_items = items
state.mission_op = "upload"   # เธรด MAVLink จะตอบเฉพาะตอนมีงานอัปโหลดจริงเท่านั้น

for seq in range(len(items)):
    mavlink_link._send_mission_item(seq)

sends = v.calls("mission_item_int_send")
check("ส่งครบทุกรายการ", len(sends) == 4, f"got {len(sends)}")

# signature: (tgt_sys, tgt_comp, seq, frame, command, current, autocontinue,
#             p1, p2, p3, p4, x, y, z)
home = sends[0][1]
check("HOME ใช้ frame 0 (GLOBAL)", home[3] == 0, f"frame={home[3]}")
check("HOME ใช้ cmd 16 (NAV_WAYPOINT)", home[4] == 16)
# current = 0 ทุกรายการรวมทั้ง HOME เหมือน Mission Planner
# mav_mission.cs -> upload() เรียก setWPAsync(..., current: 0, autocontinue: 1)
# ให้ทุกจุด  เลข 1 ที่แถวแรกของไฟล์ .waypoints เป็นข้อกำหนดของรูปแบบไฟล์
# คนละเรื่องกับที่ส่งบนสาย  (ArduPilot ไม่ได้เก็บช่องนี้ตอนรับภารกิจด้วยซ้ำ)
check("HOME current = 0 (ตาม Mission Planner)", home[5] == 0, f"current={home[5]}")
check("ทุกรายการ current = 0", all(c[1][5] == 0 for c in sends),
      str([c[1][5] for c in sends]))
check("ทุกรายการ autocontinue = 1", all(c[1][6] == 1 for c in sends),
      str([c[1][6] for c in sends]))
check("HOME lat scale 1e7", home[11] == int(round(18.8372903 * 1e7)), f"x={home[11]}")
check("HOME lng scale 1e7", home[12] == int(round(98.4529484 * 1e7)))
check("HOME alt = 327.92", abs(home[13] - 327.92) < 1e-6)

wp = sends[1][1]
check("waypoint ใช้ frame 3 (GLOBAL_RELATIVE_ALT)", wp[3] == 3, f"frame={wp[3]}")
check("waypoint cmd 16", wp[4] == 16)
check("waypoint current = 0", wp[5] == 0)
check("waypoint autocontinue = 1", wp[6] == 1)
check("waypoint alt ส่งค่าจริง (ไม่ใช่ 0)", abs(wp[13] - 1.0) < 1e-6, f"z={wp[13]}")
check("seq ตรงตำแหน่ง", [s[1][2] for s in sends] == [0, 1, 2, 3])

rtl = sends[3][1]
check("RTL cmd 20", rtl[4] == 20)

# ตำแหน่งไม่เพี้ยนเกิน 1 ซม. (1e-7 องศา ~ 1.1 ซม.)
check("lat/lng แม่นระดับ 1e-7", abs(sends[1][1][11] / 1e7 - 18.8112297) < 1e-7)

# --- 2. อัปโหลดครบวงจร ----------------------------------------------------
print("\n[2] การอัปโหลดภารกิจครบวงจร")
v = reset_state()


async def run_upload(wp_radius=None):
    task = asyncio.ensure_future(mission.upload_mission(items, wp_radius))

    # จำลองบอร์ดตอบกลับ: ack ของ clear -> ขอทีละจุด -> ack ปิดท้าย
    async def responder():
        await asyncio.sleep(0.05)
        state.mission_events["ack"] = 0                       # ack ของ MISSION_CLEAR_ALL
        while not state.mission_events["requests"]:
            await asyncio.sleep(0.05)
            if state.vehicle.calls("waypoint_count_send"):
                for s in range(len(items)):
                    state.mission_events["requests"][s] = time.time()
                    mavlink_link._send_mission_item(s)
                break
        await asyncio.sleep(0.1)
        state.mission_events["ack"] = mavutil.mavlink.MAV_MISSION_ACCEPTED

    await asyncio.gather(task, responder())


asyncio.get_event_loop().run_until_complete(run_upload(None))

# Mission Planner เริ่มที่ MISSION_COUNT เลย ไม่ล้างภารกิจเก่าก่อน
# ถ้าล้างแล้วอัปโหลดล้ม ในโดรนจะไม่เหลือภารกิจอะไรให้บินต่อ
check("ไม่ส่ง MISSION_CLEAR_ALL", len(v.calls("waypoint_clear_all_send")) == 0)
check("ส่ง MISSION_COUNT ถูกจำนวน", v.calls("waypoint_count_send")[0][1][0] == 4)
check("อัปโหลดสำเร็จ", state.mission_events["ack"] == mavutil.mavlink.MAV_MISSION_ACCEPTED)
check("ไม่เขียนพารามิเตอร์เมื่อไม่ได้สั่ง", len(v.calls("param_set_send")) == 0,
      f"param_set ถูกเรียก {len(v.calls('param_set_send'))} ครั้ง")
check("จำภารกิจที่อยู่ในรถไว้", len(state.active_mission_items) == 4)
check("totalWaypoints = จำนวนจุดไม่รวม HOME", state.telemetry_data["totalWaypoints"] == 3)
check("หยุด/เปิด telemetry stream ครบ", len(v.calls("request_data_stream_send")) >= 10)
check("ล้างสถานะ missionProgress", state.telemetry_data["missionProgress"]["type"] is None)

# --- 3. เขียนพารามิเตอร์เฉพาะเมื่อสั่ง ------------------------------------
print("\n[3] นโยบายการเขียนพารามิเตอร์")
v = reset_state()


async def run_with_param():
    async def feed_param():
        # ตอบ PARAM_VALUE ให้ set_param เห็นว่าสำเร็จ
        for _ in range(60):
            await asyncio.sleep(0.05)
            for c in v.calls("param_set_send"):
                name = c[1][2]
                if isinstance(name, bytes):
                    name = name.decode()
                state.param_events[name] = time.time()
                state.param_values[name] = c[1][3]

    task = asyncio.ensure_future(run_upload(1.5))
    feeder = asyncio.ensure_future(feed_param())
    await task
    feeder.cancel()


asyncio.get_event_loop().run_until_complete(run_with_param())
param_calls = v.calls("param_set_send")
names = {(c[1][2].decode() if isinstance(c[1][2], bytes) else c[1][2]) for c in param_calls}
# ---- รัศมีถึงจุด: หน่วยต้องถูกแปลงให้ตรงกับแต่ละเฟิร์มแวร์ ----
#
# ArduCopter ใช้ WPNAV_RADIUS หน่วย "เซนติเมตร" (ปริยาย 200 = 2 ม.)
# ต่างจาก Rover ที่ใช้ WP_RADIUS หน่วยเมตร  หน้าเว็บส่งค่ามาเป็นเมตรเสมอ
# แล้ว backend แปลงหน่วยให้ตามตาราง WP_RADIUS_PARAMS
#
# ถ้าลืมแปลง สั่ง 1.5 ม. จะกลายเป็น 1.5 เซนติเมตร ซึ่งแปลว่าโดรนจะไม่มีวัน
# "ถึงจุด" สักจุด แล้วค้างลอยอยู่กลางอากาศจนแบตหมด — ไม่มี error ให้เห็นเลย
check("เขียน WPNAV_RADIUS ของ Copter เมื่อสั่ง", "WPNAV_RADIUS" in names, str(names))
check("เขียน WP_RADIUS เผื่อบอร์ดรุ่นเก่าด้วย", "WP_RADIUS" in names, str(names))

by_name = {}
for c in param_calls:
    nm = c[1][2].decode() if isinstance(c[1][2], bytes) else c[1][2]
    by_name[nm] = c[1][3]
check("WPNAV_RADIUS แปลงเป็นเซนติเมตรแล้ว (1.5 ม. -> 150)",
      abs(by_name.get("WPNAV_RADIUS", 0) - 150.0) < 1e-6, str(by_name))
check("WP_RADIUS ยังเป็นเมตรตามเดิม (1.5 ม. -> 1.5)",
      abs(by_name.get("WP_RADIUS", 0) - 1.5) < 1e-6, str(by_name))

# --- 4. ดาวน์โหลด ---------------------------------------------------------
print("\n[4] การดาวน์โหลดภารกิจ")
v = reset_state()


class FakeItem:
    def __init__(self, seq, frame, command, x, y, z, p1=0.0):
        self.seq, self.frame, self.command = seq, frame, command
        self.x, self.y, self.z = x, y, z
        self.param1, self.param2, self.param3, self.param4 = p1, 0.0, 0.0, 0.0
        self.current, self.autocontinue = 0, 1

    def get_type(self):
        return "MISSION_ITEM_INT"


async def run_download():
    task = asyncio.ensure_future(mission.download_mission())

    async def responder():
        await asyncio.sleep(0.05)
        state.mission_events["count"] = 3
        await asyncio.sleep(0.05)
        for s, (lat, lng, cmd, fr) in enumerate(
            [(18.8372903, 98.4529484, 16, 0), (18.8112297, 98.4424238, 16, 3), (0.0, 0.0, 20, 3)]
        ):
            state.mission_events["items"][s] = FakeItem(s, fr, cmd, int(lat * 1e7), int(lng * 1e7), 1.0)
            await asyncio.sleep(0.02)

    await asyncio.gather(task, responder())


asyncio.get_event_loop().run_until_complete(run_download())
di = state.downloaded_items
check("ดาวน์โหลดครบทุกรายการ", len(di) == 3, f"got {len(di)}")
check("แปลง degE7 กลับเป็นองศาถูกต้อง", abs(di[1].lat - 18.8112297) < 1e-7, f"lat={di[1].lat}")
check("เก็บ frame ไว้ครบ", di[0].frame == 0 and di[1].frame == 3)
check("เก็บ command ไว้ครบ", di[2].command == 20)
check("ส่ง MISSION_ACK ปิดท้าย", len(v.calls("mission_ack_send")) >= 1)
check("totalWaypoints อัปเดตจากการดาวน์โหลด", state.telemetry_data["totalWaypoints"] == 2)

# --- 5. RTCM fragmentation ------------------------------------------------
print("\n[5] การแบ่ง fragment ของ RTCM (เทียบ InjectGpsData ของ MP)")
v = reset_state()


# หมายเหตุ: inject_rtcm_to_pixhawk() ตอนนี้แค่หย่อนลงคิวให้เธรดส่ง
# การแบ่ง fragment เกิดใน _write_rtcm() จึงทดสอบตัวนั้นโดยตรง
def frag_test(length, expected_frags, label):
    v.sent.clear()
    state.rtcm_seq_id = 0
    rtk._write_rtcm(bytes([0xD3] * length))
    calls = v.calls("gps_rtcm_data_send")
    check(f"{label}: จำนวน fragment = {expected_frags}", len(calls) == expected_frags,
          f"got {len(calls)}")
    return calls


# MP: nopackets = length/180 + 1  (จำกัด 4)
frag_test(100, 1, "แพ็กเก็ต 100 ไบต์")
c = frag_test(180, 2, "แพ็กเก็ต 180 ไบต์ (ต้องมี terminator)")
if len(c) == 2:
    check("terminator มี len = 0", c[1][1][1] == 0, f"len={c[1][1][1]}")
    check("fragment แรกยาว 180", c[0][1][1] == 180)
    check("bit0 (is_fragmented) ถูกตั้ง", c[0][1][0] & 1 == 1)
    check("frag id ของก้อนที่สอง = 1", (c[1][1][0] >> 1) & 0x3 == 1)
c = frag_test(200, 2, "แพ็กเก็ต 200 ไบต์")
if len(c) == 2:
    check("ก้อนที่สองยาว 20", c[1][1][1] == 20)
c = frag_test(100, 1, "แพ็กเก็ตเดี่ยว")
if c:
    check("แพ็กเก็ตเดี่ยวไม่ตั้ง bit0", c[0][1][0] & 1 == 0, f"flags={c[0][1][0]}")

v.sent.clear()
rtk._write_rtcm(bytes([0xD3] * 900))
check("แพ็กเก็ตใหญ่เกิน 720 ไบต์ ต้องทิ้ง (เหมือน MP)", len(v.calls("gps_rtcm_data_send")) == 0)

v.sent.clear()
state.rtcm_seq_id = 0
rtk._write_rtcm(bytes([0xD3] * 50))
rtk._write_rtcm(bytes([0xD3] * 50))
calls = v.calls("gps_rtcm_data_send")
check("seq เพิ่มทีละ 1 ต่อข้อความ", (calls[1][1][0] >> 3) - (calls[0][1][0] >> 3) == 1)

check("payload ถูก pad เป็น 180 เสมอ", all(len(c[1][2]) == 180 for c in calls))

# --- 6. ตัวแยกแพ็กเก็ต RTCM3 ----------------------------------------------
print("\n[6] ตัวแยกแพ็กเก็ต RTCM3")


def make_rtcm(payload: bytes) -> bytes:
    n = len(payload)
    head = bytes([0xD3, (n >> 8) & 0x03, n & 0xFF])
    body = head + payload
    crc = rtk.crc24q(body)
    return body + bytes([(crc >> 16) & 0xFF, (crc >> 8) & 0xFF, crc & 0xFF])


p = rtk.RTCM3Parser()
pkt1 = make_rtcm(bytes(range(50)))
pkt2 = make_rtcm(bytes(range(30)))
check("แยกแพ็กเก็ตเดียวได้", len(p.feed(pkt1)) == 1)
check("แยกสองแพ็กเก็ตติดกันได้", len(p.feed(pkt2 + pkt1)) == 2)

p = rtk.RTCM3Parser()
check("รับข้อมูลทีละครึ่งได้", len(p.feed(pkt1[:20])) == 0 and len(p.feed(pkt1[20:])) == 1)

p = rtk.RTCM3Parser()
check("ข้าม preamble ปลอมได้", len(p.feed(b"\xD3\x00\x05junk" + pkt1)) == 1)

p = rtk.RTCM3Parser()
bad = bytearray(make_rtcm(bytes(range(40))))
bad[-1] ^= 0xFF
check("ทิ้งแพ็กเก็ต CRC ผิด", len(p.feed(bytes(bad))) == 0)


def crc24q_reference(data: bytes) -> int:
    """CRC-24Q แบบตาราง (RTCM 10403 / Qualcomm) สร้างจากนิยาม polynomial ตรง ๆ

    ใช้เป็นตัวเทียบอิสระกับ rtk.crc24q ที่เป็นแบบ bitwise
    """
    poly = 0x1864CFB
    table = []
    for i in range(256):
        crc = i << 16
        for _ in range(8):
            crc <<= 1
            if crc & 0x1000000:
                crc ^= poly
        table.append(crc & 0xFFFFFF)

    crc = 0
    for b in data:
        crc = ((crc << 8) & 0xFFFFFF) ^ table[((crc >> 16) ^ b) & 0xFF]
    return crc


import random  # noqa: E402

random.seed(20260803)
mismatch = 0
for _ in range(500):
    blob = bytes(random.getrandbits(8) for _ in range(random.randint(1, 300)))
    if rtk.crc24q(blob) != crc24q_reference(blob):
        mismatch += 1
check("crc24q ตรงกับตัวเทียบอิสระ 500 ชุด", mismatch == 0, f"ต่างกัน {mismatch} ชุด")
check("crc24q อยู่ในช่วง 24 บิตเสมอ", all(0 <= rtk.crc24q(bytes([i])) <= 0xFFFFFF for i in range(256)))

# --- 7. UBX ---------------------------------------------------------------
print("\n[7] ข้อความ UBX")
msg = rtk.build_ubx_tmode3(60, 20000, mode=1)
check("TMODE3 ยาว 48 ไบต์", len(msg) == 48, f"len={len(msg)}")
check("TMODE3 header ถูกต้อง", msg[:6] == b"\xB5\x62\x06\x71\x28\x00")
check("TMODE3 checksum ถูกต้อง", msg[-2:] == rtk.ubx_checksum(msg[2:-2]))
check("TMODE3 mode = 1", msg[6 + 2] == 1)

lla = rtk.build_ubx_tmode3_fixed_lla(18.6252170, 98.5178880, 300.0)
check("TMODE3-LLA ยาว 48 ไบต์", len(lla) == 48)
check("TMODE3-LLA checksum ถูกต้อง", lla[-2:] == rtk.ubx_checksum(lla[2:-2]))
import struct  # noqa: E402
flags = struct.unpack_from("<H", lla, 6 + 2)[0]
check("TMODE3-LLA flags = mode2 + lla", flags == 0x0102, hex(flags))
lat_e7 = struct.unpack_from("<i", lla, 6 + 4)[0]
check("TMODE3-LLA lat ถูกต้อง", lat_e7 == 186252170, str(lat_e7))

# --- 8. แปลง waypoint แบบเดิม --------------------------------------------
print("\n[8] ความเข้ากันได้ย้อนหลัง (payload แบบพิกัดล้วน)")
from app.models import Waypoint  # noqa: E402

conv = mission.waypoints_to_items(
    [Waypoint(lat=18.81, lng=98.4373), Waypoint(lat=18.82, lng=98.4473)],
    default_alt=1.0,
    home={"lat": 18.83, "lng": 98.4573, "alt": 300.0},
)
check("แทรก HOME ให้อัตโนมัติ", len(conv) == 3)
check("HOME ใช้ค่าจากบอร์ด", abs(conv[0].lat - 18.83) < 1e-9 and conv[0].frame == 0)
check("waypoint ใช้ frame 3", conv[1].frame == 3 and conv[2].frame == 3)
check("alt ถูกใส่ให้", abs(conv[1].alt - 1.0) < 1e-9)

conv2 = mission.waypoints_to_items([Waypoint(lat=18.81, lng=98.4373)], 0.0, None)
check("ไม่มี HOME -> ใช้จุดแรก", abs(conv2[0].lat - 18.81) < 1e-9)


# --- 9. ตรงกับ Mission Planner ---------------------------------------------
#
# เทียบกับซอร์สจริงใน mp_src/
#   ExtLibs/ArduPilot/mav_mission.cs              -> upload()
#   ExtLibs/ArduPilot/Mavlink/MAVLinkInterface.cs -> setWPAsync() / setWPACK()
#   ExtLibs/Utilities/locationwp.cs               -> isLocationCommand()
print("\n[9] ความเข้ากันได้กับ Mission Planner")

from app.config import is_location_command   # noqa: E402

# ---- ก) คำสั่งไหนใช้ x/y เป็นพิกัด ----
for cmd, want in [
    (16, True),    # NAV_WAYPOINT
    (19, True),    # NAV_LOITER_TIME
    (21, True),    # NAV_LAND
    (22, True),    # NAV_TAKEOFF
    (94, True),    # NAV_PAYLOAD_PLACE
    (201, True),   # DO_SET_ROI  (MP ติด [hasLocation] ให้ตัวนี้)
    (178, False),  # DO_CHANGE_SPEED
    (183, False),  # DO_SET_SERVO
    (206, False),  # DO_SET_CAM_TRIGG_DIST
    (211, False),  # DO_GRIPPER
    (113, False),  # CONDITION_DISTANCE
]:
    check(f"cmd {cmd} ใช้พิกัด = {want}", is_location_command(cmd) is want,
          str(is_location_command(cmd)))

# ---- ข) คูณ 1e7 เฉพาะคำสั่งที่เป็นพิกัด ----
#
# คำสั่ง DO_* ใช้ช่อง x/y เป็นค่าดิบ ไม่ใช่ละติจูด/ลองจิจูด
# ถ้าคูณ 1e7 ให้ ค่าที่บอร์ดได้รับจะผิดไปสิบล้านเท่า
#
# ภารกิจที่ระบบนี้สร้างเองตั้งเป็น 0 อยู่แล้ว (0 × 1e7 = 0) จึงไม่เคยเห็นผล
# แต่ไฟล์ .waypoints ที่นำเข้าจาก Mission Planner อาจมีค่าจริงอยู่ในช่องนั้น
v = reset_state()
mixed = [
    MissionItem(seq=0, frame=0, command=16, lat=18.8372903, lng=98.4529484, alt=327.9),
    MissionItem(seq=1, frame=3, command=22, lat=0.0, lng=0.0, alt=10.0),
    # DO_SET_SERVO พร้อมค่าดิบในช่อง x/y (เลียนแบบไฟล์จาก MP)
    MissionItem(seq=2, frame=3, command=183, p1=9, p2=1900, lat=7.0, lng=3.0, alt=0.0),
    MissionItem(seq=3, frame=3, command=206, p1=15, lat=0.0, lng=0.0, alt=0.0),
]
state.upload_items = mixed
state.mission_op = "upload"
for seq in range(len(mixed)):
    mavlink_link._send_mission_item(seq)

ms = v.calls("mission_item_int_send")
check("คำสั่งพิกัด: คูณ 1e7", ms[0][1][11] == int(round(18.8372903 * 1e7)),
      str(ms[0][1][11]))
check("DO_SET_SERVO: ส่งค่าดิบ ไม่คูณ 1e7", ms[2][1][11] == 7 and ms[2][1][12] == 3,
      f"x={ms[2][1][11]} y={ms[2][1][12]}")
check("DO_SET_CAM_TRIGG_DIST: ศูนย์ก็ยังเป็นศูนย์",
      ms[3][1][11] == 0 and ms[3][1][12] == 0)
check("DO_* ยังส่ง p1/p2 ครบ", ms[2][1][7] == 9 and ms[2][1][8] == 1900,
      f"p1={ms[2][1][7]} p2={ms[2][1][8]}")

# ---- ค) ค่าดิบที่เกินช่วง int32 ต้องไม่ทำให้แพ็กเก็ตพัง ----
v = reset_state()
state.upload_items = [
    MissionItem(seq=0, frame=3, command=183, lat=9e18, lng=0.0, alt=0.0),
]
state.mission_op = "upload"
mavlink_link._send_mission_item(0)
check("ค่าดิบเกิน int32 -> ข้ามจุดนั้น ไม่ส่งของพัง",
      len(v.calls("mission_item_int_send")) == 0)

# ---- ง) ค่า current/autocontinue ตรงกับที่ MP ส่ง ----
#
# mav_mission.cs: setWPAsync(..., current: 0, autocontinue: 1) ให้ทุกจุด
# รวมทั้ง seq 0 ที่เป็น HOME
v = reset_state()
state.upload_items = [
    MissionItem(seq=0, frame=0, command=16, current=1, lat=18.8, lng=98.3873, alt=300.0),
    MissionItem(seq=1, frame=3, command=16, current=0, lat=18.81, lng=98.4373, alt=30.0),
]
state.mission_op = "upload"
for seq in range(2):
    mavlink_link._send_mission_item(seq)
cs = v.calls("mission_item_int_send")
check("แม้ item บอก current=1 ก็ยังส่ง 0 ออกไป", cs[0][1][5] == 0, str(cs[0][1][5]))
check("autocontinue = 1 ทุกจุด", all(c[1][6] == 1 for c in cs))

# ---------------------------------------------------------------------------
print("\n[10] เลือกชนิดแพ็กเก็ตตามความสามารถของบอร์ด (MISSION_INT)")
# ---------------------------------------------------------------------------
#
# Mission Planner เช็คบิตนี้ก่อนเสมอ
#   mav_mission.cs -> upload()
#   bool use_int = (cs.capabilities & MAV_PROTOCOL_CAPABILITY.MISSION_INT) > 0
#
# ของเราเดิมส่ง MISSION_ITEM_INT ตลอดโดยไม่ถาม — บอร์ด/เฟิร์มแวร์ที่ไม่รองรับ
# จะทิ้งแพ็กเก็ตเงียบ ๆ แล้วขอ seq เดิมซ้ำไปเรื่อย ๆ จนอัปโหลดค้างโดยไม่มี
# ข้อความบอกสาเหตุ

MISSION_INT_BIT = mavutil.mavlink.MAV_PROTOCOL_CAPABILITY_MISSION_INT

# ---- ก) ยังไม่รู้ = ใช้ตัวใหม่ (ArduPilot ที่ยังรองรับอยู่ประกาศบิตนี้ทุกรุ่น) ----
state.capabilities = None
check("capabilities = None -> ใช้ MISSION_ITEM_INT", mavlink_link.use_mission_int() is True)

# ---- ข) บอร์ดประกาศว่ารองรับ ----
state.capabilities = MISSION_INT_BIT | 1 | 2
check("บอร์ดประกาศ MISSION_INT -> ใช้ MISSION_ITEM_INT", mavlink_link.use_mission_int() is True)

# ---- ค) บอร์ดตอบแล้วแต่ไม่มีบิตนี้ ----
state.capabilities = 1 | 2 | 8
check("บอร์ดไม่มี MISSION_INT -> ไม่ใช้", mavlink_link.use_mission_int() is False)
# 0 ต่างจาก None: ตอบแล้วและไม่รองรับอะไรเลย
state.capabilities = 0
check("capabilities = 0 -> ไม่ใช้ (ต่างจาก None)", mavlink_link.use_mission_int() is False)

# ---- ง) ขาส่ง: ต้องเปลี่ยนไปใช้ MISSION_ITEM และหารพิกัดกลับเป็นองศา ----
LAT, LNG = 18.8112297, 98.4126645
v = reset_state()
state.capabilities = 1
state.upload_items = [MissionItem(seq=0, frame=3, command=16, lat=LAT, lng=LNG, alt=30.0)]
state.mission_op = "upload"
mavlink_link._send_mission_item(0)
check("บอร์ดเก่า -> ไม่ส่ง MISSION_ITEM_INT", len(v.calls("mission_item_int_send")) == 0)
olds = v.calls("mission_item_send")
check("บอร์ดเก่า -> ส่ง MISSION_ITEM แทน", len(olds) == 1, str(len(olds)))
if olds:
    a = olds[0][1]
    # MISSION_ITEM เก็บ x/y เป็น float องศา ไม่ใช่ degE7
    check("MISSION_ITEM ส่งพิกัดเป็นองศา (lat)", abs(a[11] - LAT) < 1e-6, str(a[11]))
    check("MISSION_ITEM ส่งพิกัดเป็นองศา (lng)", abs(a[12] - LNG) < 1e-6, str(a[12]))
    check("MISSION_ITEM ยังส่ง frame/cmd/alt ครบ",
          a[3] == 3 and a[4] == 16 and abs(a[13] - 30.0) < 1e-6, str(a[3:5]) + str(a[13]))
    check("MISSION_ITEM ใช้ current = 0 เหมือนกัน", a[5] == 0, str(a[5]))

# ---- จ) คำสั่งที่ x/y ไม่ใช่พิกัด ต้องไม่ถูกหาร 1e7 ----
#
# DO_SET_SERVO เก็บค่าดิบในช่อง x/y ถ้าหารกลับเหมือนพิกัด ค่าที่บอร์ดได้รับ
# จะเล็กลงสิบล้านเท่า (เทียบกับขาส่งของ MP ที่แยกด้วย isLocationCommand)
v = reset_state()
state.capabilities = 1
state.upload_items = [MissionItem(seq=0, frame=3, command=183, lat=1000.0, lng=0.0, alt=0.0)]
state.mission_op = "upload"
mavlink_link._send_mission_item(0)
raw = v.calls("mission_item_send")
check("คำสั่ง DO_* ส่งค่าดิบ ไม่หาร 1e7",
      raw and abs(raw[0][1][11] - 1000.0) < 1e-6, str(raw and raw[0][1][11]))

# ---- ฉ) บอร์ดรองรับ = ต้องกลับไปใช้ MISSION_ITEM_INT เหมือนเดิม ----
v = reset_state()
state.capabilities = MISSION_INT_BIT
state.upload_items = [MissionItem(seq=0, frame=3, command=16, lat=LAT, lng=LNG, alt=30.0)]
state.mission_op = "upload"
mavlink_link._send_mission_item(0)
check("บอร์ดรองรับ -> ส่ง MISSION_ITEM_INT", len(v.calls("mission_item_int_send")) == 1)
check("บอร์ดรองรับ -> ไม่ส่ง MISSION_ITEM", len(v.calls("mission_item_send")) == 0)
ints = v.calls("mission_item_int_send")
check("MISSION_ITEM_INT ยังเก็บพิกัดเป็น degE7",
      ints and ints[0][1][11] == int(round(LAT * 1e7)), str(ints and ints[0][1][11]))

# ---- ช) ขาดาวน์โหลด: ขอด้วยชนิดที่บอร์ดเข้าใจ ----
#
# บอร์ดที่ไม่รองรับจะไม่ตอบ MISSION_REQUEST_INT เลย แล้วการดาวน์โหลดจะล้ม
# ทุกจุดทั้งที่ลิงก์ปกติดี


async def one_download_request(caps):
    """เริ่มดาวน์โหลดแล้วหยุดทันทีที่เห็นว่าขอจุดแรกไปแบบไหน"""
    v = reset_state()
    state.capabilities = caps
    task = asyncio.ensure_future(mission.download_mission())
    # ตอบ MISSION_COUNT = 1 ให้ผ่านด่านแรก แล้วปล่อยให้มันขอจุดที่ 0
    for _ in range(200):
        await asyncio.sleep(0.02)
        if v.calls("mission_request_list_send"):
            state.mission_events["count"] = 1
        if v.calls("mission_request_int_send") or v.calls("mission_request_send"):
            break
    await mission.cancel_current(quiet=True)
    try:
        await asyncio.wait_for(task, timeout=5.0)
    except Exception:
        pass
    return v


loop = asyncio.get_event_loop()

vd = loop.run_until_complete(one_download_request(MISSION_INT_BIT))
check("ดาวน์โหลด: บอร์ดรองรับ -> ขอด้วย MISSION_REQUEST_INT",
      len(vd.calls("mission_request_int_send")) >= 1)
check("ดาวน์โหลด: บอร์ดรองรับ -> ไม่ใช้ MISSION_REQUEST ตัวเก่า",
      len(vd.calls("mission_request_send")) == 0)

vd = loop.run_until_complete(one_download_request(1))
check("ดาวน์โหลด: บอร์ดเก่า -> ขอด้วย MISSION_REQUEST",
      len(vd.calls("mission_request_send")) >= 1)
check("ดาวน์โหลด: บอร์ดเก่า -> ไม่ใช้ MISSION_REQUEST_INT",
      len(vd.calls("mission_request_int_send")) == 0)

# คืนค่าให้เทสต์ถัดไปเริ่มจากสถานะปกติ
state.capabilities = None

# ---------------------------------------------------------------------------
print("\n[11] บันทึกข้อความ MAVLink ดิบ (แท็บดีบัก)")
# ---------------------------------------------------------------------------


class FakeMsg:
    """ข้อความ MAVLink ปลอมที่หน้าตาเหมือนของ pymavlink พอให้ record_raw ใช้ได้"""

    def __init__(self, mtype, fields, sysid=1, compid=1):
        self._type = mtype
        self._fields = fields
        self._sys = sysid
        self._comp = compid

    def get_type(self):
        return self._type

    def get_srcSystem(self):
        return self._sys

    def get_srcComponent(self):
        return self._comp

    def to_dict(self):
        d = dict(self._fields)
        d["mavpackettype"] = self._type
        return d


state.raw_clear()
state.raw_log_enabled = True
state.raw_log_mute = set()

state.record_raw(FakeMsg("HEARTBEAT", {"type": 2, "autopilot": 3}))
state.record_raw(FakeMsg("STATUSTEXT", {"severity": 4, "text": b"PreArm: GPS\x00\x00"}))
rows, last_id, dropped = state.raw_snapshot()
check("เก็บแพ็กเก็ตครบทั้งสองตัว", len(rows) == 2, str(len(rows)))
check("ไม่เอา mavpackettype มาเป็นฟิลด์ซ้ำ", "mavpackettype" not in rows[0]["fields"])
check("bytes ถูกถอดเป็นข้อความและตัด NUL ท้าย",
      rows[1]["fields"]["text"] == "PreArm: GPS", repr(rows[1]["fields"]["text"]))
check("id เพิ่มขึ้นเรื่อย ๆ", rows[0]["id"] < rows[1]["id"])
check("next ตรงกับ id ล่าสุด", last_id == rows[-1]["id"], str(last_id))

# ขอของที่ใหม่กว่า id ที่มีแล้ว ต้องไม่ได้ของซ้ำ
rows2, _, _ = state.raw_snapshot(since=last_id)
check("ขอของใหม่กว่า id ล่าสุด -> ไม่มีของซ้ำ", rows2 == [], str(len(rows2)))

# NaN / Infinity ต้องไม่หลุดออกไปเป็น JSON ที่เบราว์เซอร์ parse ไม่ได้
state.raw_clear()
state.record_raw(FakeMsg("VFR_HUD", {"airspeed": float("nan"), "alt": float("inf"),
                                     "climb": float("-inf"), "throttle": 0}))
rows, _, _ = state.raw_snapshot()
f = rows[0]["fields"]
check("NaN กลายเป็นข้อความ", f["airspeed"] == "NaN", repr(f["airspeed"]))
check("Infinity กลายเป็นข้อความ", f["alt"] == "Infinity", repr(f["alt"]))
check("-Infinity กลายเป็นข้อความ", f["climb"] == "-Infinity", repr(f["climb"]))
import json as _json  # noqa: E402
try:
    _json.dumps(rows, allow_nan=False)
    json_ok = True
except ValueError:
    json_ok = False
check("ผลลัพธ์ทั้งก้อนเป็น JSON ที่ถูกต้อง (ไม่มี NaN เปล่า)", json_ok)

# ---- ชนิดที่ปิดเก็บ: ไม่ลงล็อก แต่ยังนับอัตรา ----
state.raw_clear()
state.raw_log_mute = {"ATTITUDE"}
for _ in range(5):
    state.record_raw(FakeMsg("ATTITUDE", {"roll": 0.1}))
state.record_raw(FakeMsg("MISSION_ACK", {"type": 0}))
rows, _, _ = state.raw_snapshot()
check("ชนิดที่ปิดไว้ไม่ถูกเก็บลงล็อก",
      [r["type"] for r in rows] == ["MISSION_ACK"], str([r["type"] for r in rows]))
table = {r["type"]: r for r in state.raw_rate_table()}
check("ชนิดที่ปิดไว้ยังถูกนับอัตราให้ดู", table["ATTITUDE"]["count"] == 5,
      str(table.get("ATTITUDE")))
check("ตารางอัตราบอกว่าชนิดนั้นถูกปิดอยู่", table["ATTITUDE"]["muted"] is True)
check("ชนิดที่เปิดอยู่ไม่ถูกทำเครื่องหมายว่าปิด", table["MISSION_ACK"]["muted"] is False)

# ---- ปิดการเก็บทั้งหมด ----
state.raw_clear()
state.raw_log_mute = set()
state.raw_log_enabled = False
state.record_raw(FakeMsg("HEARTBEAT", {"type": 2}))
rows, _, _ = state.raw_snapshot()
check("ปิดการเก็บแล้วต้องไม่เก็บอะไรเลย", rows == [], str(len(rows)))
check("ปิดการเก็บแล้วไม่นับอัตราด้วย", state.raw_rate_table() == [])
state.raw_log_enabled = True

# ---- วงแหวนเต็มต้องดันของเก่าออกและนับว่าตกไปกี่ตัว ----
state.raw_clear()
over = state.RAW_LOG_MAX + 25
for i in range(over):
    state.record_raw(FakeMsg("HEARTBEAT", {"n": i}))
rows, _, dropped = state.raw_snapshot(limit=state.RAW_LOG_MAX)
check("วงแหวนไม่โตเกินขนาดที่ตั้งไว้", len(rows) == state.RAW_LOG_MAX, str(len(rows)))
check("นับจำนวนที่ตกไปถูกต้อง", dropped == 25, str(dropped))
check("ของที่เหลือคือของใหม่สุด", rows[-1]["fields"]["n"] == over - 1,
      str(rows[-1]["fields"]["n"]))

# ---- BAD_DATA ต้องไม่ถูกเก็บ ----
#
# pymavlink คืน BAD_DATA ทุกครั้งที่เจอไบต์ขยะบนลิงก์ ซึ่งบนวิทยุ 57600
# ที่สัญญาณอ่อนมีได้เป็นร้อยตัวต่อวินาที ถ้าเก็บด้วยจะกลืนของจริงหมด
state.raw_clear()
state.record_raw(FakeMsg("BAD_DATA", {"data": b"\xff\xff"}))
rows, _, _ = state.raw_snapshot()
check("BAD_DATA ไม่ถูกเก็บ", rows == [], str(len(rows)))

# ---- กรองตามชนิด ----
state.raw_clear()
state.record_raw(FakeMsg("HEARTBEAT", {"a": 1}))
state.record_raw(FakeMsg("MISSION_ACK", {"type": 0}))
state.record_raw(FakeMsg("MISSION_COUNT", {"count": 9}))
rows, last_id, _ = state.raw_snapshot(types=["MISSION_ACK", "MISSION_COUNT"])
check("กรองตามชนิดได้", [r["type"] for r in rows] == ["MISSION_ACK", "MISSION_COUNT"],
      str([r["type"] for r in rows]))
# สำคัญ: ต้องคืน id ล่าสุดที่ "มีอยู่จริง" ไม่ใช่ id ของรายการที่ผ่านตัวกรอง
# ไม่งั้นถ้าชุดนั้นถูกกรองจนว่าง หน้าเว็บจะวนขอของเดิมซ้ำไม่จบ
check("next เป็น id ล่าสุดในวงแหวน ไม่ใช่ของที่ผ่านตัวกรอง",
      last_id == rows[-1]["id"] + 0 or last_id >= rows[-1]["id"], str(last_id))
rows, last_id2, _ = state.raw_snapshot(types=["NOT_A_REAL_TYPE"])
check("กรองจนว่าง next ก็ยังขยับไปข้างหน้า", rows == [] and last_id2 == last_id,
      f"{len(rows)} {last_id2} {last_id}")

state.raw_clear()


# ---------------------------------------------------------------------------
print("\n[12] ขอ HOME ซ้ำจนได้ (บนลิงก์วิทยุจริงแพ็กเก็ตหายได้)")
# ---------------------------------------------------------------------------
#
# HOME เป็น seq 0 ของทุกภารกิจที่อัปโหลด และเป็นจุดที่ตัวจำลองใช้ไต่ขึ้น/ลงจอด
# ของเดิมขอครั้งเดียวตอนเชื่อมต่อ ถ้าหายก็ไม่มีใครขอซ้ำตลอดการบิน

v = reset_state()
mavlink_link.telemetry_data["home"] = None
mavlink_link._home_asked_at = 0.0
mavlink_link._home_ask_count = 0
mavlink_link._home_recheck = False
mavlink_link._was_armed = False

check("ยังไม่มี HOME -> ต้องขอ", mavlink_link.home_needs_request() is True)
check("ขอแล้วสำเร็จ", mavlink_link.request_home() is True)
check("ขอครั้งแรกใช้ GET_HOME_POSITION (410)",
      v.calls("command_long_send")[0][1][2] == mavutil.mavlink.MAV_CMD_GET_HOME_POSITION,
      str(v.calls("command_long_send")[0][1][2]))

# ขอรัว ๆ ไม่ได้ — ต้องเว้นจังหวะ ไม่งั้นยิงใส่วิทยุวินาทีละครั้งเปล่า ๆ
check("ขอแล้วต้องรอครบจังหวะก่อนขอซ้ำ", mavlink_link.home_needs_request() is False)

# ครบจังหวะแล้วขอซ้ำ และต้องสลับไปใช้วิธีที่สอง
mavlink_link._home_asked_at = time.time() - mavlink_link.HOME_RETRY_SEC - 0.1
check("ครบจังหวะแล้วขอซ้ำได้", mavlink_link.home_needs_request() is True)
mavlink_link.request_home()
second = v.calls("command_long_send")[1][1]
check("ครั้งที่สองสลับไปใช้ REQUEST_MESSAGE (512)",
      second[2] == mavutil.mavlink.MAV_CMD_REQUEST_MESSAGE, str(second[2]))
check("REQUEST_MESSAGE ระบุ msgid ของ HOME_POSITION",
      second[4] == mavutil.mavlink.MAVLINK_MSG_ID_HOME_POSITION, str(second[4]))

# ---- ได้ HOME แล้วต้องหยุดขอ ----
mavlink_link.telemetry_data["home"] = {"lat": 18.8, "lng": 98.3873, "alt": 320.0}
mavlink_link._home_asked_at = 0.0
check("ได้ HOME แล้วต้องเลิกขอ", mavlink_link.home_needs_request() is False)

# ---- ห้ามแทรกคำขอระหว่างโอนภารกิจ ----
#
# ตอนอัปโหลด/ดาวน์โหลด stream ถูกปิดไว้หมดเพื่อให้วิทยุว่างสำหรับรายการภารกิจ
# การยัดคำขออื่นเข้าไปตอนนั้นเคยเป็นเหตุให้การโอนล้มมาแล้ว
mavlink_link.telemetry_data["home"] = None
mavlink_link._home_asked_at = 0.0
state.mission_op = "upload"
check("กำลังโอนภารกิจ -> ห้ามขอ HOME", mavlink_link.home_needs_request() is False)
state.mission_op = None
check("โอนเสร็จแล้วขอได้", mavlink_link.home_needs_request() is True)

# ---- ไม่ได้ต่อบอร์ด -> ไม่ขอ ----
state.vehicle = None
check("ไม่ได้ต่อบอร์ด -> ไม่ขอ", mavlink_link.home_needs_request() is False)
check("ไม่ได้ต่อบอร์ด -> request_home คืน False ไม่ throw",
      mavlink_link.request_home() is False)

# ---- ติดอาวุธแล้ว HOME ย้าย ต้องขอใหม่ ----
#
# ArduPilot ตั้ง HOME ใหม่ตรงจุดที่ติดอาวุธ  ถ้าไม่ขอใหม่ seq 0 ของภารกิจ
# ที่อัปโหลดหลังจากนี้จะชี้ไปที่เดิม ซึ่งอาจห่างจากจุดปล่อยจริงหลายสิบเมตร
v = reset_state()
mavlink_link.telemetry_data["home"] = {"lat": 18.8, "lng": 98.3873, "alt": 320.0}
mavlink_link._home_asked_at = time.time()
mavlink_link._home_recheck = False
check("มี HOME อยู่แล้วและยังไม่ติดอาวุธ -> ไม่ขอ",
      mavlink_link.home_needs_request() is False)

# จำลองสิ่งที่ตัวจัดการ HEARTBEAT ทำตอนเห็นขอบขาขึ้นของการติดอาวุธ
mavlink_link._home_recheck = True
mavlink_link._home_asked_at = 0.0
check("เพิ่งติดอาวุธ -> ขอ HOME ใหม่แม้จะมีค่าเดิมอยู่",
      mavlink_link.home_needs_request() is True)
mavlink_link.request_home()
check("ขอแล้วเคลียร์ภาระ ไม่ขอซ้ำไม่จบ", mavlink_link._home_recheck is False)
mavlink_link._home_asked_at = 0.0
check("ขอหลังติดอาวุธไปแล้ว -> กลับมาเงียบ",
      mavlink_link.home_needs_request() is False)

# ---- ตัดการเชื่อมต่อต้องล้าง HOME ของบอร์ดตัวเก่า ----
mavlink_link.telemetry_data["home"] = {"lat": 1.0, "lng": 2.0, "alt": 3.0}
state.capabilities = 999
mavlink_link.disconnect()
check("ตัดการเชื่อมต่อแล้วล้าง HOME", mavlink_link.telemetry_data["home"] is None)
check("ตัดการเชื่อมต่อแล้วล้าง capabilities", state.capabilities is None)

state.vehicle = None
mavlink_link._home_asked_at = 0.0
mavlink_link._home_ask_count = 0
mavlink_link._home_recheck = False
mavlink_link._was_armed = False

# ---------------------------------------------------------------------------
print("\n[13] ต่อบอร์ดไม่ติด ต้องบอกสาเหตุที่แก้ได้")
# ---------------------------------------------------------------------------
#
# นี่คือจุดที่เจ็บที่สุดตอนต่อบอร์ดจริงครั้งแรก เพราะอาการบนจอของทุกสาเหตุ
# เหมือนกันหมด: สถานะยังขึ้น "ยังไม่เชื่อมต่อ"
#
# ของเดิมไม่จับ exception ของการเปิดพอร์ตเลย ปล่อยให้ข้อความของ pyserial
# หลุดไปถึงหน้าเว็บดิบ ๆ เช่น
#     could not open port 'COM4': PermissionError(13, 'Access is denied.', None, 5)
# ซึ่งไม่ได้บอกว่าต้องไปปิดโปรแกรมที่ถือพอร์ตอยู่

_real_conn = mavutil.mavlink_connection


def fake_open(exc):
    """ให้การเปิดพอร์ตโยน exception ที่ต้องการ"""
    def _f(*a, **k):
        raise exc
    return _f


def try_connect(exc, port="COM42", baud=57600):
    state.telemetry_data["alerts"] = []
    mavutil.mavlink_connection = fake_open(exc)
    try:
        return mavlink_link.connect(port, baud)
    finally:
        mavutil.mavlink_connection = _real_conn


# ---- ก) พอร์ตถูกโปรแกรมอื่นถืออยู่ (เจอบ่อยสุด: ลืมกด Disconnect ใน MP) ----
ok, msg = try_connect(
    PermissionError(13, "Access is denied.", None, 5)
)
check("พอร์ตถูกถือ -> คืน False ไม่ throw", ok is False)
check("พอร์ตถูกถือ -> บอกให้ไปปิดโปรแกรมอื่น",
      "โปรแกรมอื่น" in msg and "Mission Planner" in msg, msg)
check("พอร์ตถูกถือ -> ไม่โชว์ข้อความ pyserial ดิบ",
      "PermissionError" not in msg, msg)
check("พอร์ตถูกถือ -> บันทึกลงข้อความระบบระดับร้ายแรง",
      any("เชื่อมต่อบอร์ดไม่สำเร็จ" in a["text"] and a["severity"] <= 2
          for a in state.telemetry_data["alerts"]))

# ข้อความแบบที่ pyserial โยนจริงบน Windows (เป็น SerialException ไม่ใช่ PermissionError)
ok, msg = try_connect(
    Exception("could not open port 'COM4': PermissionError(13, 'Access is denied.', None, 5)")
)
check("ข้อความ Access is denied ก็ต้องแยกออกได้", "โปรแกรมอื่น" in msg, msg)

# ---- ข) ไม่มีพอร์ตนั้นอยู่จริง (ถอดสาย / รายชื่อเก่า) ----
ok, msg = try_connect(
    Exception("could not open port 'COM99': FileNotFoundError(2, "
              "'The system cannot find the file specified.', None, 2)")
)
check("ไม่พบพอร์ต -> คืน False", ok is False)
check("ไม่พบพอร์ต -> บอกให้กดค้นหาพอร์ตใหม่",
      "ไม่พบพอร์ต" in msg and "ค้นหาพอร์ต" in msg, msg)
check("ไม่พบพอร์ต -> ระบุชื่อพอร์ตที่ลองไว้", "COM42" in msg, msg)

# ---- ค) สาเหตุอื่นที่ไม่รู้จัก ต้องยังคืนข้อความ ไม่ใช่เงียบหรือพัง ----
ok, msg = try_connect(Exception("อะไรก็ไม่รู้"))
check("สาเหตุที่ไม่รู้จัก -> ยังคืน False พร้อมข้อความ",
      ok is False and "อะไรก็ไม่รู้" in msg, msg)

# ---- ง) สถานะต้องสะอาดหลังล้มเหลว ----
#
# ถ้าปล่อย state.vehicle ค้างไว้เป็น connection ที่ใช้ไม่ได้ หน้าเว็บจะขึ้นว่า
# "เชื่อมต่อแล้ว" แล้วทุกคำสั่งหลังจากนั้นจะหายไปเงียบ ๆ
check("ล้มเหลวแล้วต้องไม่ค้าง vehicle ไว้", state.vehicle is None)
check("ล้มเหลวแล้วต้องล้าง capabilities", state.capabilities is None)
check("ล้มเหลวแล้วต้องล้าง HOME", state.telemetry_data["home"] is None)

state.telemetry_data["alerts"] = []

print("\n" + "=" * 74)
print(f"ผลรวม: ผ่าน {PASS} / ล้มเหลว {FAIL}")
print("=" * 74)
sys.exit(1 if FAIL else 0)
