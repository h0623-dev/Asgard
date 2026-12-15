"""붐힐마을 공식 에셋(NEXON REPLAY Lab Track)에서 이 게임에 쓰는 것만 골라 public/boomhill/ 을 만든다.

⚠️ Lab Track 참가 승인을 받은 창작자만 이용할 수 있다(원본 저장소 LICENSE). 결과물은 git에 올리지 않는다.

usage:
  python3 -I build_assets.py list-paths                    # BnB 저장소 sparse-checkout 경로 출력
  python3 -I build_assets.py build <hub_dir> <bnb_dir> <out_dir>
"""
import json
import os
import shutil
import sys

KIT_FILES = {
    'characters': ['dao', 'bazzi', 'dizni', 'marid'],
    'effects': ['balloon', 'stream', 'trap_bubble'],
    'items': [],
    'tiles': ['grass', 'grass_alt', 'road', 'box_red', 'box_orange', 'house_red', 'house_blue', 'tree'],
}

# 샘플 키트에 없는 캐릭터: 원본(2d/020_bomber)의 부위 레이어를 키트와 같은 방식으로 합성한다.
# 게임 데이터(src/shared/data.ts CHAR_IDS)의 id -> 원본 캐릭터 코드
BOMBERS = {
    'uni': 'C02',
    'mos': 'C03',
    'ethi': 'C05',
    'kephi': 'C07',
    'sue': 'C08',
    'lodumani': 'C14',
}
# 키트 동작 이름 -> 원본 동작 이름
BOMBER_ACTIONS = {
    'walk_down': 'WalkDown', 'walk_up': 'WalkUp', 'walk_left': 'WalkLeft', 'walk_right': 'WalkRight',
    'die': 'Die', 'faint': 'Faint', 'hurrah': 'Hurrah',
}
SHEET_COLUMNS = 8

# 아이콘: 이름 -> 원본 그림(첫 프레임만 쓴다)
ICONS = {
    # 아이템 카드 (src/shared/data.ts ITEMS)
    'card_shoe': '050_item/Item__Shoe',
    'card_turtle': '050_item/Item__Turtle0',
    'card_balloon': '050_item/Item__Bomb',
    'card_banana': '050_item/Item__Banana00',
    'card_ginseng': '050_item/Item__ItemWildGinseng',
    'card_owl': '050_item/Item__Owl',
    'card_potion': '050_item/Item__Potion',
    'card_shield': '050_item/Item__Shield',
    'card_devil': '050_item/Item__RedDevil',
    'card_star': '050_item/Item__SuperStar',
    'card_needle': '050_item/Item__ItemNeedleL',
    'coin': '050_item/Item__CoinGold',
    # 보드 칸 표시 (src/game/BoardScene.ts)
    'tile_item': '050_item/Item__Present',
    'tile_curse': '050_item/Item__BlackDevil',
    'tile_arena': '050_item/Item__Punch',
    'tile_joker': '050_item/Item__RandomBox',
    # 보드 꾸미기
    'deco_fountain': '040_tile/Tile00__Fountain00',
    'deco_windmill': '040_tile/Tile00__Windmill',
    # 이모티콘(src/shared/protocol.ts EMOTES)
    'emote_hi': '010_ui/Emoticon__ShoutSticker_Dao01',
    'emote_gg': '010_ui/Emoticon__ShoutSticker_Bazzi01',
    'emote_wow': '010_ui/Emoticon__ShoutSticker_Uni01',
    'emote_sorry': '010_ui/Emoticon__ShoutSticker_Soo01',
}

CELL = 40  # 붐힐 BnB 맵 한 칸(px)


def list_paths():
    for code in BOMBERS.values():
        for action in BOMBER_ACTIONS.values():
            print(f'/2d/020_bomber/Character__{code}-{action}*')
    for src in ICONS.values():
        print(f'/2d/{src}.png')
        print(f'/2d/{src}.json')


def bomber_layers(bnb_dir, code, action):
    """한 동작의 부위 레이어 파일들을 그리는 순서대로: 부위 A→B→C(글자 없는 것은 맨 앞), 부위마다 Static 다음 Adjust"""
    import re
    folder = os.path.join(bnb_dir, '2d', '020_bomber')
    pat = re.compile(rf'^Character__{code}-{action}(?:_([A-Z]))?Layer(Static|Adjust)\.json$')
    found = []
    for name in os.listdir(folder):
        m = pat.match(name)
        if m:
            found.append(((m.group(1) or ''), 0 if m.group(2) == 'Static' else 1, os.path.join(folder, name[:-5])))
    return [base for _, _, base in sorted(found)]


def compose_bomber(bnb_dir, code, Image):
    """원본 레이어를 합성해 샘플 키트와 같은 형식의 캐릭터 시트를 만든다.

    각 레이어 프레임의 center 는 캐릭터가 선 칸의 왼쪽 아래(맨 아랫줄 픽셀)에서 프레임 왼쪽 위까지의 거리다.
    다오(C00)로 같은 방식으로 합성하면 샘플 키트 dao.png 와 픽셀 단위로 같다.
    """
    ANCHOR = 400  # 넉넉한 작업 캔버스 위의 기준점
    actions = {}
    for kit_name, action in BOMBER_ACTIONS.items():
        layers = bomber_layers(bnb_dir, code, action)
        if not layers:
            raise SystemExit(f'{code}: {action} 레이어가 없습니다(fetch.sh 를 다시 실행하세요)')
        per_index = {}
        named = {}
        for base in layers:
            with open(base + '.json', encoding='utf-8') as f:
                atlas = json.load(f)
            sheet = Image.open(base + '.png').convert('RGBA')
            for fr in atlas['frames']:
                parts = per_index.setdefault(fr['index'], [])  # 빈 프레임도 깜빡임 연출에 쓰이므로 남긴다
                if fr.get('empty') or not fr.get('w'):
                    continue
                parts.append((sheet.crop((fr['x'], fr['y'], fr['x'] + fr['w'], fr['y'] + fr['h'])), fr['center']))
            for anim in atlas.get('animations') or []:
                for nm in anim['name'].split('+'):
                    nm = nm.strip()
                    if nm not in named or len(anim['frames']) > len(named[nm]['frames']):
                        named[nm] = anim
        # 동작 이름(예: 'Walk Down', 'Die')과 같은 애니메이션을 우선, 없으면 가장 긴 것
        want = {'WalkDown': 'Walk Down', 'WalkUp': 'Walk Up', 'WalkLeft': 'Walk Left', 'WalkRight': 'Walk Right'}.get(action, action)
        seq = named.get(want) or (max(named.values(), key=lambda a: len(a['frames'])) if named else None)
        release = named.get('Release')
        frames = {}
        for index, parts in per_index.items():
            canvas = Image.new('RGBA', (ANCHOR * 2, ANCHOR * 2), (0, 0, 0, 0))
            for crop, c in parts:
                canvas.alpha_composite(crop, (ANCHOR - c['x'], ANCHOR - c['y']))
            frames[index] = canvas
        order = [i for i in (seq['frames'] if seq else sorted(frames)) if i in frames]
        ms = [m or 100 for m in (seq['frame_ms'] if seq else [100] * len(order))][:len(order)]
        actions[kit_name] = (frames, order, ms, [i for i in release['frames'] if i in frames] if release else None)

    # 모든 프레임을 담는 공통 크기
    boxes = [im.getbbox() for frames, _, _, _ in actions.values() for im in frames.values()]
    boxes = [b for b in boxes if b]
    x0, y0 = min(b[0] for b in boxes), min(b[1] for b in boxes)
    x1, y1 = max(b[2] for b in boxes), max(b[3] for b in boxes)
    fw, fh = x1 - x0, y1 - y0
    tiles, animations = [], {}
    def add(im):
        tiles.append(im.crop((x0, y0, x1, y1)))
        return len(tiles) - 1
    for kit_name, (frames, order, ms, release) in actions.items():
        sheet_index = {i: add(frames[i]) for i in sorted(set(order) | set(release or []))}
        seq = [sheet_index[i] for i in order]
        if kit_name.startswith('walk_'):
            animations[kit_name] = {'frames': seq, 'frame_ms': ms, 'loop': True}
            animations['idle_' + kit_name[5:]] = {'frames': [seq[0]], 'frame_ms': [1000], 'loop': True}
        elif kit_name == 'die':
            animations['trapped'] = {'frames': seq[:2], 'frame_ms': [120, 120], 'loop': True}
            animations['die'] = {'frames': seq, 'frame_ms': ms, 'loop': False}
        elif kit_name == 'hurrah':
            animations['hurrah'] = {'frames': seq, 'frame_ms': ms, 'loop': False}
            rel = [sheet_index[i] for i in release] if release else [seq[0], seq[-1], seq[0]]
            animations['release'] = {'frames': rel, 'frame_ms': [240, 120, 120][:len(rel)], 'loop': False}
        else:
            animations[kit_name] = {'frames': seq, 'frame_ms': ms, 'loop': False}
    rows = (len(tiles) + SHEET_COLUMNS - 1) // SHEET_COLUMNS
    sheet = Image.new('RGBA', (SHEET_COLUMNS * fw, rows * fh), (0, 0, 0, 0))
    for i, im in enumerate(tiles):
        sheet.paste(im, ((i % SHEET_COLUMNS) * fw, (i // SHEET_COLUMNS) * fh))
    # 키트 offset: 칸 왼쪽 위에서 본 프레임 왼쪽 위. 기준점은 칸 왼쪽, 맨 아랫줄(위에서 CELL-1)
    meta = {
        'frame_w': fw, 'frame_h': fh, 'columns': SHEET_COLUMNS, 'frame_count': len(tiles),
        'offset': {'x': x0 - ANCHOR, 'y': y0 - ANCHOR + CELL - 1}, 'animations': animations,
    }
    return sheet, meta


def portrait(sheet, meta, Image):
    """정면(idle_down) 첫 프레임의 윗부분을 정사각형으로 잘라 초상화로 쓴다"""
    i = meta['animations']['idle_down']['frames'][0]
    fw, fh, cols = meta['frame_w'], meta['frame_h'], meta['columns']
    frame = sheet.crop(((i % cols) * fw, (i // cols) * fh, (i % cols) * fw + fw, (i // cols) * fh + fh))
    bx0, by0, bx1, by1 = frame.getbbox()
    side = max(bx1 - bx0, 1)
    cx = (bx0 + bx1) // 2
    out = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    out.paste(frame.crop((cx - side // 2, by0, cx - side // 2 + side, by0 + side)), (0, 0))
    return out


def build(hub_dir, bnb_dir, out_dir):
    from PIL import Image  # 지연 import: list-paths 는 PIL 없이도 동작

    # 예전 빌드에서 남은 파일이 섞이지 않게 비우고 시작(생성물 폴더)
    shutil.rmtree(out_dir, ignore_errors=True)
    os.makedirs(out_dir, exist_ok=True)

    # 1) 샘플 키트(캐릭터, 효과, 아이템, 타일) 그대로 복사
    kit_src = os.path.join(hub_dir, 'sample-kit')
    with open(os.path.join(kit_src, 'kit.json'), encoding='utf-8') as f:
        kit = json.load(f)
    kit_out = {'cell_size': kit['cell_size'], 'tick_ms': kit['tick_ms']}
    for group, names in KIT_FILES.items():
        os.makedirs(os.path.join(out_dir, 'kit', group), exist_ok=True)
        kit_out[group] = {}
        for name in names:
            meta = kit[group][name]
            shutil.copyfile(os.path.join(kit_src, meta['file']), os.path.join(out_dir, 'kit', meta['file']))
            kit_out[group][name] = {k: meta[k] for k in ('file', 'frame_w', 'frame_h', 'columns', 'frame_count', 'offset', 'animations') if k in meta}

    # 1-1) 키트에 없는 캐릭터 합성
    for cid, code in BOMBERS.items():
        sheet, meta = compose_bomber(bnb_dir, code, Image)
        meta = {'file': f'characters/{cid}.png', **meta}
        sheet.save(os.path.join(out_dir, 'kit', meta['file']), optimize=True)
        kit_out['characters'][cid] = meta

    # 1-2) 초상화(모든 캐릭터)
    os.makedirs(os.path.join(out_dir, 'kit', 'portraits'), exist_ok=True)
    for cid, meta in kit_out['characters'].items():
        sheet = Image.open(os.path.join(out_dir, 'kit', meta['file'])).convert('RGBA')
        portrait(sheet, meta, Image).save(os.path.join(out_dir, 'kit', 'portraits', f'{cid}.png'), optimize=True)

    # 1-3) 아이콘(첫 프레임)
    os.makedirs(os.path.join(out_dir, 'kit', 'icons'), exist_ok=True)
    for name, src in ICONS.items():
        base = os.path.join(bnb_dir, '2d', src)
        with open(base + '.json', encoding='utf-8') as f:
            atlas = json.load(f)
        fr = next(fr for fr in atlas['frames'] if fr.get('w'))
        img = Image.open(base + '.png').convert('RGBA').crop((fr['x'], fr['y'], fr['x'] + fr['w'], fr['y'] + fr['h']))
        img.save(os.path.join(out_dir, 'kit', 'icons', f'{name}.png'), optimize=True)

    with open(os.path.join(out_dir, 'kit.json'), 'w', encoding='utf-8') as f:
        json.dump(kit_out, f, ensure_ascii=False, indent=1)

    with open(os.path.join(out_dir, 'manifest.json'), 'w', encoding='utf-8') as f:
        json.dump({'source': 'NEXON REPLAY Boomhill Open Assets (Lab Track)',
                   'kit': KIT_FILES, 'bombers': BOMBERS, 'icons': list(ICONS)}, f, ensure_ascii=False, indent=1)
    print(f'ok: kit {sum(len(v) for v in KIT_FILES.values())} files, characters +{len(BOMBERS)}, icons {len(ICONS)}')


if __name__ == '__main__':
    if len(sys.argv) >= 2 and sys.argv[1] == 'list-paths':
        list_paths()
    elif len(sys.argv) == 5 and sys.argv[1] == 'build':
        build(sys.argv[2], sys.argv[3], sys.argv[4])
    else:
        print(__doc__)
        sys.exit(2)
