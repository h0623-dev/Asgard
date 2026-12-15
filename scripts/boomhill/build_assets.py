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

# 게임 데이터(src/data/enemies.ts)의 sprite 키와 같아야 한다.
# role -> 원본 그림 id (2d/070_monster/<id>.png/.json)
MONSTERS = {
    # 1장: 항구 (문어해적단)
    'SM00': {'walk': 'Monster__SM00_Walking_Left', 'die': 'Monster__SM00_Die'},
    'SM22': {'walk': 'Monster__SM22_Walking_Left', 'die': 'Monster__SM22_Die'},
    'SM01': {'walk': 'Monster__SM01_Walking_Left', 'die': 'Monster__SM01_Die'},
    'BM00': {'walk': 'Monster__BM00_walking_left', 'die': 'Monster__BM00_Die', 'attack': 'Monster__BM00_attack_left'},
    # 2장: 포레스트 (골렘)
    'SM16': {'walk': 'Monster__SM16_WalkingLeft', 'die': 'Monster__SM16_Die'},
    'SM05': {'walk': 'Monster__SM05_WalkingLeft', 'die': 'Monster__SM05_Die'},
    'SM15': {'walk': 'Monster__SM15_WalkingLeft'},
    'BM07': {'walk': 'Monster__BM07_WalkingLeft', 'attack': 'Monster__BM07_AttackLeft'},
    # 3장: 남쪽 평원 (황제물개 군단)
    'SM09': {'walk': 'Monster__SM09_Walking_Left', 'die': 'Monster__SM09_Die'},
    'SM13': {'walk': 'Monster__SM13_WalkingLeft', 'die': 'Monster__SM13_Die'},
    'SM14': {'walk': 'Monster__SM14_WalkLeft', 'die': 'Monster__SM14_Die'},
    'BM02': {'walk': 'Monster__BM02_WalkingLeft', 'die': 'Monster__BM02_Die', 'attack': 'Monster__BM02_AttackB_Left'},
    # 4장: 베거이 사막
    'S2_KUO': {'walk': 'MonsterSeason2__M_Kuo_Walk', 'die': 'MonsterSeason2__M_Kuo_Die'},
    'S2_MONKEY': {'walk': 'MonsterSeason2__M_Monkey_Walk_Left', 'die': 'MonsterSeason2__M_Monkey_Die_Left'},
    'S2_SANCHO': {'walk': 'MonsterSeason2__M_Sancho_Walk_Left', 'die': 'MonsterSeason2__M_Sancho_Die_Left'},
    'S2_BM09': {'walk': 'MonsterSeason2__BM09_WalkingLeft', 'attack': 'MonsterSeason2__BM09_AttackLeft1'},
}

KIT_FILES = {
    'characters': ['dao', 'bazzi', 'dizni', 'marid'],
    'effects': ['balloon', 'stream', 'trap_bubble'],
    'items': ['balloon_up', 'power_up', 'speed_up', 'max_power'],
    'tiles': ['grass', 'grass_alt', 'road', 'box_red', 'box_orange', 'house_red', 'house_blue', 'tree'],
}

# 샘플 키트에 없는 캐릭터: 원본(2d/020_bomber)의 부위 레이어를 키트와 같은 방식으로 합성한다.
# 게임 데이터(src/data/characters.ts)의 id -> 원본 캐릭터 코드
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
    # 크아 아이템 강화
    'item_damage': '050_item/Item__MaxPower',
    'item_balloon': '050_item/Item__Bomb',
    'item_power': '050_item/Item__Fire',
    'item_fuse': '030_avatar/Icon__Sandglass',
    'item_speed': '050_item/Item__Shoe',
    'item_gold': '050_item/Item__CoinPocketGold',
    # 장비(등급 0~4)
    'hat_0': '030_avatar/Icon__CharDeco_A0037icon',
    'hat_1': '030_avatar/Icon__CharDeco_A0036icon',
    'hat_2': '030_avatar/Icon__CharDeco_A0033icon',
    'hat_3': '030_avatar/Icon__CharDeco_A0038icon',
    'hat_4': '030_avatar/Icon__CharDeco_A0030icon',
    'outfit_0': '030_avatar/Icon__CharDeco_E0001icon',
    'outfit_1': '030_avatar/Icon__CharDeco_D0018icon',
    'outfit_2': '030_avatar/Icon__CharDeco_D0026icon',
    'outfit_3': '030_avatar/Icon__CharDeco_E0023icon',
    'outfit_4': '030_avatar/Icon__CharDeco_D0039icon',
    'trinket_0': '030_avatar/Icon__CharDeco_G0001icon',
    'trinket_1': '030_avatar/Icon__CharDeco_G0002icon',
    'trinket_2': '030_avatar/Icon__CharDeco_G0003icon',
    'trinket_3': '030_avatar/Icon__CharDeco_G0018icon',
    'trinket_4': '030_avatar/Icon__CharDeco_G0011icon',
}

ATLAS_MAX_W = 2048
CELL = 40  # 붐힐 BnB 맵 한 칸(px)


def footprint(key):
    """몬스터가 차지하는 칸 수(가로). 보스(BMxx)는 3칸, 나머지는 1칸."""
    return 3 if key.split('_')[-1].startswith('BM') else 1


def list_paths():
    for spec in MONSTERS.values():
        for asset_id in spec.values():
            print(f'/2d/070_monster/{asset_id}.png')
            print(f'/2d/070_monster/{asset_id}.json')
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


def load_atlas(bnb_dir, asset_id):
    base = os.path.join(bnb_dir, '2d', '070_monster', asset_id)
    with open(base + '.json', encoding='utf-8') as f:
        atlas = json.load(f)
    return atlas, base + '.png'


def build(hub_dir, bnb_dir, out_dir):
    from PIL import Image  # 지연 import: list-paths 는 PIL 없이도 동작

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

    # 2) 몬스터: 고른 동작의 프레임만 잘라 한 장의 아틀라스로 묶는다
    crops = []   # (name, image, pivot)
    anims = {}
    for key, spec in MONSTERS.items():
        anims[key] = {}
        for role, asset_id in spec.items():
            atlas, png = load_atlas(bnb_dir, asset_id)
            sheet = Image.open(png).convert('RGBA')
            by_index = {fr['index']: fr for fr in atlas['frames'] if not fr.get('empty') and fr.get('w')}
            # 정지(1프레임) 동작이 먼저 오는 경우가 많아 가장 긴 동작을 고른다
            seq = max(atlas['animations'], key=lambda a: len(a['frames'])) if atlas.get('animations') else None
            order = [i for i in (seq['frames'] if seq else sorted(by_index)) if i in by_index]
            ms = (seq['frame_ms'] if seq else [100] * len(order))
            names, durations = [], []
            for step, idx in enumerate(order):
                fr = by_index[idx]
                name = f'{key}/{role}/{idx}'
                if name not in names:
                    img = sheet.crop((fr['x'], fr['y'], fr['x'] + fr['w'], fr['y'] + fr['h']))
                    c = fr.get('center')
                    # 원본 center 는 몬스터가 차지하는 칸(40px 격자)의 왼쪽 아래 모서리다.
                    # 화면에서는 "발밑 가운데"가 기준점이 되도록 칸 너비의 절반만큼 오른쪽으로 옮긴다.
                    half = CELL * footprint(key) / 2
                    pivot = {'x': (c['x'] + half) / fr['w'], 'y': c['y'] / fr['h']} if c else {'x': 0.5, 'y': 1.0}
                    if not any(n == name for n, _, _ in crops):
                        crops.append((name, img, pivot))
                names.append(name)
                durations.append(ms[step] if step < len(ms) and ms[step] else 100)
            anims[key][role] = {'frames': names, 'ms': durations}

    # 선반(shelf) 방식으로 배치
    crops.sort(key=lambda t: -t[1].height)
    x = y = shelf_h = 0
    placed = []
    for name, img, pivot in crops:
        if x + img.width > ATLAS_MAX_W:
            x, y, shelf_h = 0, y + shelf_h + 1, 0
        placed.append((name, img, pivot, x, y))
        x += img.width + 1
        shelf_h = max(shelf_h, img.height)
    height = y + shelf_h
    width = max(px + im.width for _, im, _, px, _ in placed)
    atlas_img = Image.new('RGBA', (width, height), (0, 0, 0, 0))
    frames = {}
    for name, img, pivot, px, py in placed:
        atlas_img.paste(img, (px, py))
        frames[name] = {
            'frame': {'x': px, 'y': py, 'w': img.width, 'h': img.height},
            'rotated': False, 'trimmed': False,
            'spriteSourceSize': {'x': 0, 'y': 0, 'w': img.width, 'h': img.height},
            'sourceSize': {'w': img.width, 'h': img.height},
            'pivot': pivot,
        }
    atlas_img.save(os.path.join(out_dir, 'monsters.png'), optimize=True)
    with open(os.path.join(out_dir, 'monsters.json'), 'w', encoding='utf-8') as f:
        json.dump({'frames': frames, 'meta': {'image': 'monsters.png', 'size': {'w': width, 'h': height}, 'scale': 1}}, f)
    with open(os.path.join(out_dir, 'monsters-anims.json'), 'w', encoding='utf-8') as f:
        json.dump(anims, f, ensure_ascii=False, indent=1)

    with open(os.path.join(out_dir, 'manifest.json'), 'w', encoding='utf-8') as f:
        json.dump({'source': 'NEXON REPLAY Boomhill Open Assets (Lab Track)', 'monsters': list(MONSTERS),
                   'kit': KIT_FILES, 'bombers': BOMBERS, 'icons': list(ICONS), 'atlas': {'w': width, 'h': height, 'frames': len(frames)}}, f, ensure_ascii=False, indent=1)
    print(f'ok: kit {sum(len(v) for v in KIT_FILES.values())} files, characters +{len(BOMBERS)}, icons {len(ICONS)}, monsters {len(MONSTERS)} ({len(frames)} frames, atlas {width}x{height})')


if __name__ == '__main__':
    if len(sys.argv) >= 2 and sys.argv[1] == 'list-paths':
        list_paths()
    elif len(sys.argv) == 5 and sys.argv[1] == 'build':
        build(sys.argv[2], sys.argv[3], sys.argv[4])
    else:
        print(__doc__)
        sys.exit(2)
