"""Assemble the Shortage Scout demo video from the captured frames (video/capture.mjs) and
the voice-over (script.json + work/audio/*.wav): each scene's footage is fitted to its
voice-over (waits are time-lapsed), captions are burned in -> video/demo.mp4 (1080p)."""
import hashlib, json, os, re, subprocess, sys

ROOT = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(ROOT, 'work')
FF = '/Users/godmode/apps/video-briefing-studio/node_modules/ffmpeg-static/ffmpeg'
LEAD, TAIL = 0.35, 0.75      # silence before / after each scene's voice-over
MIN_SPEED, MAX_SPEED = 0.8, 3.0
os.makedirs(os.path.join(WORK, 'scenes'), exist_ok=True)


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise SystemExit(r.stderr[-2000:])
    return r


def ts(t):
    h, rem = divmod(t, 3600)
    m, s = divmod(rem, 60)
    return f'{int(h):02d}:{int(m):02d}:{int(s):02d},{int(round((s - int(s)) * 1000)):03d}'


script = json.load(open(os.path.join(ROOT, 'script.json')))
frames = json.load(open(os.path.join(WORK, 'frames.json')))
srt, t_global, parts_v, parts_a = [], 0.0, [], []
for s in script:
    sid, vo = s['id'], s['dur']
    fr = [f for f in frames if f['scene'] == sid]
    # Drop exact duplicates (same bytes) so they merge into one longer frame.
    kept, last_hash = [], None
    for f in fr:
        h = hashlib.md5(open(f['file'], 'rb').read()).hexdigest()
        if h != last_hash:
            kept.append(f)
            last_hash = h
    kept.append(fr[-1]) if kept[-1] is not fr[-1] else None
    natural = []
    for i, x in enumerate(kept):
        d = (kept[i + 1]['t'] - x['t']) if i + 1 < len(kept) else 0.5
        natural.append(max(d, 0.02))
    T = LEAD + vo + TAIL
    # Real time when it fits; otherwise shorten only the longest still moments (waiting for
    # the model) until the scene fits at MAX_SPEED.
    cap = max(natural)
    if sum(natural) / T > MAX_SPEED:
        lo, hi = 0.05, max(natural)
        for _ in range(40):
            mid = (lo + hi) / 2
            if sum(min(d, mid) for d in natural) / T > MAX_SPEED:
                hi = mid
            else:
                lo = mid
        cap = lo
    durs = [min(d, cap) for d in natural]
    F = sum(durs)
    speed = min(MAX_SPEED, max(MIN_SPEED, F / T))
    out_len = F / speed
    T = max(T, out_len)
    listing = os.path.join(WORK, 'scenes', f'{sid}.txt')
    with open(listing, 'w') as f:
        for x, d in zip(kept, durs):
            f.write(f"file '{x['file']}'\nduration {d:.4f}\n")
        f.write(f"file '{kept[-1]['file']}'\n")
    pad = max(0.0, T - out_len)
    vf = (f"setpts=PTS/{speed:.4f},scale=1920:1080:force_original_aspect_ratio=decrease:flags=lanczos,"
          f"pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0xf5f7f8,fps=30,"
          f"tpad=stop_mode=clone:stop_duration={pad:.3f},trim=duration={T:.3f}")
    if s.get('url'):
        # The address of the page on screen, since screenshots have no address bar.
        label = s['url'].replace(':', '\\:').replace("'", '')
        vf += (f",drawtext=fontfile=/System/Library/Fonts/Helvetica.ttc:text='{label}':"
               f"fontsize=24:fontcolor=white:box=1:boxcolor=0x0b4f4aE6:boxborderw=10:x=(w-tw)/2:y=16")
    run([FF, '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listing, '-vf', vf,
         '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p', '-r', '30',
         os.path.join(WORK, 'scenes', f'{sid}.mp4')])
    run([FF, '-y', '-loglevel', 'error', '-i', os.path.join(WORK, 'audio', f'{sid}.wav'),
         '-af', f'adelay={int(LEAD * 1000)},apad,atrim=duration={T:.3f}', '-ar', '48000', '-ac', '1',
         os.path.join(WORK, 'scenes', f'{sid}.a.wav')])
    parts_v.append(os.path.join(WORK, 'scenes', f'{sid}.mp4'))
    parts_a.append(os.path.join(WORK, 'scenes', f'{sid}.a.wav'))
    # Captions: sentence chunks, timed by characters.
    chunks = []
    for sent in re.split(r'(?<=[.?!:])\s+', s['text']):
        words = sent.split()
        while len(words) > 14:
            chunks.append(' '.join(words[:10]))
            words = words[10:]
        if words:
            chunks.append(' '.join(words))
    total = sum(len(c) for c in chunks)
    t = t_global + LEAD
    for c in chunks:
        d = vo * len(c) / total
        srt.append((t, t + d - 0.05, c))
        t += d
    print(f'{sid:10} frames {len(kept):4} footage {F:5.1f}s speed {speed:4.2f} -> {T:5.1f}s')
    t_global += T

with open(os.path.join(WORK, 'captions.srt'), 'w') as f:
    for i, (a, b, c) in enumerate(srt, 1):
        f.write(f'{i}\n{ts(a)} --> {ts(b)}\n{c}\n\n')
with open(os.path.join(WORK, 'scenes', 'v.txt'), 'w') as f:
    f.writelines(f"file '{p}'\n" for p in parts_v)
with open(os.path.join(WORK, 'scenes', 'a.txt'), 'w') as f:
    f.writelines(f"file '{p}'\n" for p in parts_a)
run([FF, '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', os.path.join(WORK, 'scenes', 'v.txt'), '-c', 'copy', os.path.join(WORK, 'video_only.mp4')])
run([FF, '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', os.path.join(WORK, 'scenes', 'a.txt'),
     '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', '48000', os.path.join(WORK, 'vo.wav')])
style = "FontName=Helvetica,FontSize=15,PrimaryColour=&H00FFFFFF,BackColour=&HA0000000,BorderStyle=4,Outline=0,Shadow=0,MarginV=26,Alignment=2"
os.chdir(WORK)
run([FF, '-y', '-loglevel', 'error', '-i', 'video_only.mp4', '-i', 'vo.wav',
     '-vf', f"subtitles=captions.srt:force_style='{style}'",
     '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k',
     '-shortest', '-movflags', '+faststart', os.path.join(ROOT, 'demo.mp4')])
print('total', round(t_global, 1), 's')
if t_global >= 119:
    sys.exit('Video is not under 2 minutes.')
