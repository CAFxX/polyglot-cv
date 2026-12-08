# Writes a compact ICC v2.1 display-class sRGB profile (D50 PCS, Bradford-adapted primaries,
# exact sRGB piecewise TRC sampled at 1024 points, shared by r/g/b TRC tags). Public domain / CC0.
import struct, sys
def s15(v): return struct.pack('>i', round(v * 65536))
def xyz(x, y, z): return b'XYZ ' + b'\0'*4 + s15(x) + s15(y) + s15(z)
def pad(b): return b + b'\0' * (-len(b) % 4)
def desc(t):
    a = t.encode('ascii') + b'\0'
    return pad(b'desc' + b'\0'*4 + struct.pack('>I', len(a)) + a + struct.pack('>II', 0, 0) + struct.pack('>HB', 0, 0) + b'\0'*67)
def text(t): return pad(b'text' + b'\0'*4 + t.encode('ascii') + b'\0')
N = 1024
def srgb(v): return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
curv = pad(b'curv' + b'\0'*4 + struct.pack('>I', N) + b''.join(struct.pack('>H', round(srgb(i/(N-1)) * 65535)) for i in range(N)))
tags = [(b'desc', desc('sRGB IEC61966-2.1 (compact v2)')), (b'cprt', text('No copyright, use freely (CC0)')),
        (b'wtpt', xyz(0.9642, 1.0, 0.8249)),
        (b'rXYZ', xyz(0.4360747, 0.2225045, 0.0139322)), (b'gXYZ', xyz(0.3850649, 0.7168786, 0.0971045)),
        (b'bXYZ', xyz(0.1430804, 0.0606169, 0.7141733)),
        (b'rTRC', curv), (b'gTRC', curv), (b'bTRC', curv)]
off = 128 + 4 + 12 * len(tags); table = struct.pack('>I', len(tags)); data = b''; seen = {}
for sig, blob in tags:
    if blob in seen: o = seen[blob]
    else: o = off + len(data); seen[blob] = o; data += blob
    table += sig + struct.pack('>II', o, len(blob))
size = off + len(data)
hdr = (struct.pack('>I', size) + b'\0'*4 + struct.pack('>I', 0x02100000) + b'mntrRGB XYZ ' +
       struct.pack('>6H', 2024, 1, 1, 0, 0, 0) + b'acsp' + b'\0'*4 + struct.pack('>I', 0) + b'\0'*8 + b'\0'*8 +
       struct.pack('>I', 0) + s15(0.9642) + s15(1.0) + s15(0.8249) + b'\0'*4 + b'\0'*44)
assert len(hdr) == 128
open(sys.argv[1], 'wb').write(hdr + table + data)
print(sys.argv[1], size, 'bytes')
