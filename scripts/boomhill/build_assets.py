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
                   'kit': KIT_FILES, 'atlas': {'w': width, 'h': height, 'frames': len(frames)}}, f, ensure_ascii=False, indent=1)
    print(f'ok: kit {sum(len(v) for v in KIT_FILES.values())} files, monsters {len(MONSTERS)} ({len(frames)} frames, atlas {width}x{height})')


if __name__ == '__main__':
    if len(sys.argv) >= 2 and sys.argv[1] == 'list-paths':
        list_paths()
    elif len(sys.argv) == 5 and sys.argv[1] == 'build':
        build(sys.argv[2], sys.argv[3], sys.argv[4])
    else:
        print(__doc__)
        sys.exit(2)
