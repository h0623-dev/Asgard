"""붐힐마을 공식 에셋(NEXON REPLAY Lab Track)에서 이 게임에 쓰는 것만 골라 public/boomhill/ 을 만든다.

⚠️ Lab Track 참가 승인을 받은 창작자만 이용할 수 있다(원본 저장소 LICENSE). 결과물은 git에 올리지 않는다.

usage:
  python3 -I build_assets.py list-paths                    # BnB 저장소 sparse-checkout 경로 출력
  python3 -I build_assets.py build <hub_dir> <bnb_dir> <out_dir>
  python3 -I build_assets.py app-art <art_dir> <android_res_dir> <store_dir>
      # build 결과(art_dir = public/boomhill)로 앱 아이콘·스플래시와 스토어 아이콘을 만든다
"""
import json
import os
import shutil
import sys

KIT_FILES = {
    'characters': [],  # 캐릭터는 모두 원본 레이어로 합성한다(BOMBERS)
    'effects': ['balloon', 'stream', 'trap_bubble'],
    'items': [],
    'tiles': ['grass', 'grass_alt', 'road', 'box_red', 'box_orange', 'house_red', 'house_blue', 'tree'],
}

# 캐릭터: 원본(2d/020_bomber)의 부위 레이어를 샘플 키트와 같은 방식으로 합성한다.
# (샘플 키트의 다오·배찌·디지니·마리드도 같은 코드로 합성하면 키트 그림과 같다)
# 팀 색 레이어(…LayerAdjust)는 따로 표시해 두어 팀마다 색을 바꿔 칠한다(TEAM_TINT).
# 게임 데이터(src/shared/data.ts CHAR_IDS)의 id -> 원본 캐릭터 코드
BOMBERS = {
    'dao': 'C00',
    'bazzi': 'C06',
    'dizni': 'C01',
    'marid': 'C04',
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
# 자리(seat)별 팀 색. 원본 그림의 팀 색은 빨강이라 0번 자리는 그대로 쓴다.
# 팀 색 픽셀 (r,g,b)는 가장 밝은 값 hi, 가장 어두운 값 lo 로 lo + (hi-lo)*색/255 가 된다
# (빨강 255,0,0 -> 색 그대로, 밝은 반사광은 흰빛, 그늘은 어둡게). 게임(src/game/art.ts)도 같은 식을 쓴다.
TEAM_TINT = [None, (40, 110, 255), (30, 185, 60), (255, 200, 0)]
# 판 밖(로비의 캐릭터 목록·팀·뽑기)에서 쓰는 캐릭터마다의 색. None = 원본(빨강). 얼굴만 만든다(portraits/{id}_own.png)
CHAR_COLOR = {
    'dao': (40, 110, 255),       # 파랑
    'bazzi': None,               # 빨강
    'dizni': (255, 105, 180),    # 분홍
    'marid': (30, 185, 60),      # 초록
    'uni': (255, 200, 0),        # 노랑
    'kephi': (150, 70, 230),     # 보라
    'sue': (40, 190, 240),       # 하늘
    'mos': (255, 130, 20),       # 주황
    'ethi': (40, 210, 170),      # 민트
    'lodumani': (85, 85, 100),   # 검정
}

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
    # 다이아(현금으로 충전하는 재화, src/shared/wallet.ts): 보석 상자·보석 더미. 아이콘 'gem' 은 보석 상자의 파란 보석만 골라 만든다(GEM_FROM)
    'gem_box': '040_tile/Tile08__BoxJewel00',
    'gem_pile': '040_tile/Tile08__Jewel00',
    # 보드 칸 표시 (src/game/BoardScene.ts)
    'tile_item': '050_item/Item__Present',
    'tile_curse': '050_item/Item__BlackDevil',
    'tile_arena': '050_item/Item__Punch',
    'tile_joker': '050_item/Item__RandomBox',
    # 발판 물건 (src/game/BoardScene.ts PAD_OBJECTS): 특수 칸 위에 서서 둥실거리는 물건. 이름은 pad_<칸 종류>
    'pad_item': '050_item/Item__Present',
    'pad_bless': '040_tile/Tile04__Chest01',
    'pad_curse': '050_item/Item__RedDevil',
    'pad_boost': '050_item/Item__Shoe',
    'pad_fate': '050_item/Item__RandomBox',
    'pad_gauge': '050_item/Item__SuperStar',
    'pad_lucky': '050_item/Item__CoinPocketGold',
    'pad_unlucky': '050_item/Item__BananaGround',
    # 속성 깃발(1:1 대결, src/game/BoardScene.ts): 결과 화면의 깃발. 빨강 그대로가 자리 0, FLAG_TINTS 로 파랑·회색을 만든다
    'tile_flag': '010_ui/Game__Result_CaptainFlag',
    # 이모티콘(src/shared/protocol.ts EMOTES)
    'emote_hi': '010_ui/Emoticon__ShoutSticker_Dao01',
    'emote_gg': '010_ui/Emoticon__ShoutSticker_Bazzi01',
    'emote_wow': '010_ui/Emoticon__ShoutSticker_Uni01',
    'emote_sorry': '010_ui/Emoticon__ShoutSticker_Soo01',
}

# 다이아 아이콘: gem_box 그림에서 이 칸 안의 파란 보석 색만 남기고 어두운 테두리를 두른다
GEM_FROM = (14, 0, 42, 27)
GEM_EDGE = (16, 58, 110, 255)


def cut_gem(img, Image):
    """보석 상자 그림에서 파란 보석만(파랑이 빨강보다 30 넘게 밝은 칸) 남기고 1칸 테두리를 두른다"""
    part = img.crop(GEM_FROM)
    px = part.load()
    out = part.copy()
    po = out.load()
    for y in range(part.height):
        for x in range(part.width):
            r, g, b, a = px[x, y]
            po[x, y] = (r, g, b, a) if a and b > 120 and b > r + 30 and b >= g - 10 else (0, 0, 0, 0)
    out = out.crop(out.getbbox())
    w, h = out.width + 2, out.height + 2
    gem = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    gem.paste(out, (1, 1))
    gp = gem.load()
    solid = {(x, y) for y in range(h) for x in range(w) if gp[x, y][3]}
    for y in range(h):
        for x in range(w):
            if (x, y) not in solid and any((x + dx, y + dy) in solid for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                gp[x, y] = GEM_EDGE
    return gem


# 반짝 조각 아이콘 'spark'(src/shared/sparks.ts): 반짝이는 별 그림의 넷째 장에서 가장 큰 별 하나만 남기고 진한 주황 테두리를 두른다
SPARK_FROM = ('010_ui/Bonus__Star00', 3)
SPARK_EDGE = (150, 70, 0, 255)


def cut_spark(bnb_dir, Image):
    base = os.path.join(bnb_dir, '2d', SPARK_FROM[0])
    with open(base + '.json', encoding='utf-8') as f:
        fr = [fr for fr in json.load(f)['frames'] if fr.get('w')][SPARK_FROM[1]]
    img = Image.open(base + '.png').convert('RGBA').crop((fr['x'], fr['y'], fr['x'] + fr['w'], fr['y'] + fr['h']))
    px = img.load()
    w, h = img.size
    seen, best = set(), []
    for y in range(h):
        for x in range(w):
            if px[x, y][3] and (x, y) not in seen:
                part, todo = [], [(x, y)]
                seen.add((x, y))
                while todo:
                    cx, cy = todo.pop()
                    part.append((cx, cy))
                    for dx in (-1, 0, 1):
                        for dy in (-1, 0, 1):
                            q = (cx + dx, cy + dy)
                            if 0 <= q[0] < w and 0 <= q[1] < h and q not in seen and px[q][3]:
                                seen.add(q)
                                todo.append(q)
                if len(part) > len(best):
                    best = part
    x0, y0 = min(x for x, _ in best), min(y for _, y in best)
    x1, y1 = max(x for x, _ in best), max(y for _, y in best)
    star = Image.new('RGBA', (x1 - x0 + 3, y1 - y0 + 3), (0, 0, 0, 0))
    sp = star.load()
    for x, y in best:
        sp[x - x0 + 1, y - y0 + 1] = px[x, y]
    solid = {(x - x0 + 1, y - y0 + 1) for x, y in best}
    for y in range(star.height):
        for x in range(star.width):
            if (x, y) not in solid and any((x + dx, y + dy) in solid for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                sp[x, y] = SPARK_EDGE
    return star


# 속성 깃발 색 바꾸기: 원본 깃발(tile_flag, 빨강)의 빨간 천만 이 색으로(금색 장식·흰 무늬·검은 테두리는 그대로)
FLAG_TINTS = {'tile_flag_1': (40, 110, 255), 'tile_flag_n': (150, 156, 170)}


def recolor_red(img, tint):
    """빨간 천(초록·파랑이 둘 다 낮고 비슷한 빨강)만 tint 로. 밝기와 옅은 정도는 그대로 둔다"""
    out = img.copy()
    px = out.load()
    for y in range(out.height):
        for x in range(out.width):
            r, g, b, a = px[x, y]
            if not a or r < 90 or g > 0.45 * r or abs(g - b) > 0.2 * r:
                continue
            v = r / 255
            light = min(g, b) / r
            px[x, y] = tuple(round(min(255, c * v * (1 - light) + 255 * v * light)) for c in tint) + (a,)
    return out


# 주사위: 풍선 장식(BombDeco 611)에서 풍선 위로 굴러가는 빨간 주사위만 오려 쓴다(22x22, 그림은 손대지 않음).
#  이름 -> 원본 프레임 번호. die: 멈춘 모습, die_roll1~3: 구르는 모습
#  기준 프레임(DICE_KEY)은 주사위가 지폐·풍선과 떨어져 홀로 떠 있는 장면이라 그 색을 주사위 색으로 삼고,
#  다른 프레임에서는 그 색만 골라 오린다(바로 옆에 붙은 지폐 테두리가 섞이지 않게)
DICE_SRC = '030_avatar/BombDeco__Bomb611'
DICE = {'die': 5, 'die_roll1': 1, 'die_roll2': 2, 'die_roll3': 3}
DICE_KEY = 3

CELL = 40  # 붐힐 BnB 맵 한 칸(px)

# 보드 지형(src/game/village-map.ts 붐힐마을, src/game/theme-maps.ts 다른 판들): 이름 -> (원본 그림, 종류)
#  ground: 한 칸 바닥(첫 프레임 그대로) · deco: 장식(첫 프레임) · anim: 장식(원본 애니메이션 전체)
#  canal: 위아래 둑이 있는 물길 한 칸(원본 40x80 물길을 한 칸 높이로 줄여 붙임)
MAP = {
    # 바닥: 붐힐마을(Tile00) 잔디·찻길, 숲(Tile05) 풀밭·흙길, 바닷가(Tile07) 나무 길·바다
    'grass0': ('Tile00__Grass00', 'ground'),
    'grass1': ('Tile00__Grass01', 'ground'),
    'lawn0': ('Tile05__TileA00', 'ground'),
    'lawn1': ('Tile05__TileB01', 'ground'),
    'meadow0': ('Tile05__TileFlower00', 'ground'),
    'meadow1': ('Tile05__TileFlower01', 'ground'),
    'road_h': ('Tile00__Road02', 'ground'),
    'road_v': ('Tile00__Road01', 'ground'),
    'road_x': ('Tile00__Road03', 'ground'),
    'dirt': ('Tile05__Road12', 'ground'),
    'plank_h': ('Tile07__WoodRoad02', 'ground'),
    'plank_v': ('Tile07__WoodRoad00', 'ground'),
    'sea_edge': ('Tile07__Tile00', 'ground'),
    'sea': ('Tile07__Tile01', 'ground'),
    'canal0': ('Tile39__Waterway_UTile03', 'canal'),
    'canal1': ('Tile39__Waterway_UTile04', 'canal'),
    # 장식
    'house_red': ('Tile00__HouseRed', 'deco'),
    'house_blue': ('Tile00__HouseBlue', 'deco'),
    'house_yellow': ('Tile00__HouseYellow', 'deco'),
    'tree': ('Tile00__Tree00', 'deco'),
    'herb': ('Tile00__Herb00', 'deco'),
    'crate': ('Tile07__WoodBox00', 'deco'),
    'fountain': ('Tile00__Fountain00', 'anim'),
    'windmill': ('Tile00__Windmill', 'anim'),
    'flower_red': ('Tile05__Flower00', 'deco'),
    'flower_yellow': ('Tile05__Flower01', 'deco'),
    'mushroom_blue': ('Tile05__Mushroom00', 'deco'),
    'mushroom_red': ('Tile05__Mushroom01', 'deco'),
    'bigtree': ('Tile05__Tree02', 'deco'),
    'bigtree2': ('Tile05__Tree04', 'deco'),
    'roundtree': ('Tile61__Static01', 'deco'),
    'stump': ('Tile05__Tree00', 'deco'),
    'fence_white': ('Tile61__Fence00', 'deco'),
    'fence_wood': ('Tile61__Fence01', 'deco'),
    'ship_blue': ('Tile07__ShipBlue', 'anim'),
    'ship_red': ('Tile07__ShipRed', 'anim'),
    # ── 포레스트(Tile05) ──
    'lawn2': ('Tile05__TileA02', 'ground'),
    'lawn3': ('Tile05__TileB02', 'ground'),
    'bigtree3': ('Tile05__Tree03', 'deco'),
    'stump2': ('Tile05__Tree01', 'deco'),
    'plant0': ('Tile05__Plant00', 'deco'),
    'plant1': ('Tile05__Plant04', 'deco'),
    'plant2': ('Tile05__Plant07', 'deco'),
    'rock_moss': ('Tile05__Rock00', 'deco'),
    'rock_stone': ('Tile05__Rock02', 'deco'),
    'temple': ('Tile05__Temple01', 'deco'),
    'well': ('Tile05__Well00', 'anim'),
    'hedge': ('Tile05__Block01', 'deco'),
    'hedge2': ('Tile05__Block02', 'deco'),
    'apple_box': ('Tile05__Apple01', 'deco'),
    # ── 해적선(Tile04): 갑판·돛대·짐 ──
    'deck0': ('Tile04__TileA00', 'ground'),
    'deck1': ('Tile04__TileA01', 'ground'),
    'deck_path': ('Tile04__TileC00', 'ground'),
    'deck_grate': ('Tile04__TileCross04', 'ground'),
    'deck_hatch': ('Tile04__TileCross09', 'ground'),
    'mast': ('Tile04__MastTileA', 'anim'),
    'lamp': ('Tile04__Lamp01Ani', 'anim'),
    'chest_blue': ('Tile04__Chest01', 'deco'),
    'chest_red': ('Tile04__Chest04', 'deco'),
    'cargo': ('Tile04__Box03', 'deco'),
    'cargo_gold': ('Tile04__Box00', 'deco'),
    'barrel': ('Tile04__WaterTank_02', 'deco'),
    'barrel_water': ('Tile04__WaterTank_00', 'deco'),
    'bollard': ('Tile04__Rope', 'deco'),
    'cabin_door': ('Tile04__Structure01', 'deco'),
    'cabin_round': ('Tile04__Structure02', 'deco'),
    'metal_box': ('Tile04__MetalBox00', 'deco'),
    # ── 팩토리(Tile03·Tile59·TileConv): 철판·컨베이어·기계 ──
    'plate0': ('Tile03__Tile02', 'ground'),
    'plate1': ('Tile03__Tile03', 'ground'),
    'plate_bolt': ('Tile03__Tile00', 'ground'),
    'plate_vent': ('Tile03__Tile04', 'ground'),
    'plate_x': ('Tile03__Tile06', 'ground'),
    'plate_path': ('Tile59__Tile00', 'ground'),
    'belt_r': ('TileConv__Conveyor06', 'anim'),
    'belt_l': ('TileConv__Conveyor02', 'anim'),
    'belt_d': ('TileConv__Conveyor04', 'anim'),
    'machine': ('Tile03__machine', 'anim'),
    'machine_big': ('Tile59__Machine', 'anim'),
    'truck_green': ('Tile03__TruckGreen', 'deco'),
    'truck_red': ('Tile03__TruckRed', 'deco'),
    'tank_blue': ('Tile03__Glass00', 'anim'),
    'tank_green': ('Tile03__Glass01', 'anim'),
    'box_blue': ('Tile03__BoxBlue', 'deco'),
    'box_sky': ('Tile03__BoxSky', 'deco'),
    'paper_box': ('Tile03__PaperBox00', 'deco'),
    'cone': ('Tile03__Safety00', 'deco'),
    'arrow_green': ('Tile03__SafetySign00', 'deco'),
    'arrow_blue': ('Tile03__SafetySign04', 'deco'),
    'hazard': ('Tile03__Block00', 'deco'),
    'steel_block': ('Tile03__Block01', 'deco'),
    'pool': ('Tile59__Tile10', 'anim'),
    # ── 베거이 사막(Tile01) ──
    'sand0': ('Tile01__Road00', 'ground'),
    'sand1': ('Tile01__Road06', 'ground'),
    'sand2': ('Tile01__Sand00', 'ground'),
    'sand_path': ('Tile01__Sand02', 'ground'),
    'cactus': ('Tile01__Cactus00', 'deco'),
    'cactus2': ('Tile01__Cactus01', 'deco'),
    'cactus_flower': ('Tile01__Cactus02', 'deco'),
    'palm': ('Tile01__Tree00', 'deco'),
    'palm2': ('Tile01__Tree01', 'deco'),
    'oasis': ('Tile01__Oasis00', 'anim'),
    'tent_blue': ('Tile01__TentBlue', 'deco'),
    'tent_orange': ('Tile01__TentOrange', 'deco'),
    'tent_red': ('Tile01__TentRed', 'deco'),
    'hut_green': ('Tile01__Structure01', 'deco'),
    'hut_blue': ('Tile01__Structure02', 'deco'),
    'hut_olive': ('Tile01__Structure03', 'deco'),
    'desert_rock': ('Tile01__Rock00', 'deco'),
    'sand_brick': ('Tile01__Brick00', 'deco'),
    'desert_barrel': ('Tile01__Structure00', 'deco'),
    # ── 아이스리온 랜드(Tile02) ──
    'ice0': ('Tile02__Ice00', 'ground'),
    'ice1': ('Tile02__Ice01', 'ground'),
    'icewater': ('Tile02__Icewater08', 'ground'),
    'icewater2': ('Tile02__Icewater09', 'ground'),
    'ice_floe': ('Tile02__Icewater10', 'ground'),
    'snowman_blue': ('Tile02__Snowman00', 'anim'),
    'snowman_orange': ('Tile02__Snowman01', 'anim'),
    'snowman_green': ('Tile02__Snowman02', 'anim'),
    'snowman_gray': ('Tile02__Snowman03', 'anim'),
    'pine': ('Tile02__Tree00', 'deco'),
    'cabin': ('Tile02__Cabin00', 'anim'),
    'ice_block': ('Tile02__IceBlock00', 'deco'),
    'ice_block2': ('Tile02__IceBlock03', 'deco'),
    'bucket_red': ('Tile02__Bucket03', 'deco'),
    'bucket_green': ('Tile02__Bucket02', 'deco'),
    'logs': ('Tile02__Wood00', 'deco'),
    'stump_snow': ('Tile02__Wood02', 'deco'),
}
MAP_SHEET_W = 1024

# 전투 장면(src/game/BattleScene.ts): 이름 -> (원본 그림, 종류, 쓸 프레임 순서, 프레임 ms)
#  anim: 원본 center 로 맞춘 같은 크기 애니메이션(순서·ms 가 None 이면 원본 애니메이션, 없으면 전부 80ms)
#  glyphs: 글자·숫자처럼 프레임마다 따로 쓰는 그림(각자 크기 그대로)
FX = {
    'splash': ('060_effect/Bomb__Bubble00', 'anim', [1, 2, 3, 4, 5], [60, 60, 80, 100, 120]),
    'bubbles': ('060_effect/Bomb__BombExplosion004', 'anim', None, None),
    'confetti': ('060_effect/Bomb__BombExplosion015', 'anim', None, None),
    'starburst': ('060_effect/Bomb__BombExplosion017', 'anim', None, None),
    'help': ('060_effect/Bomb__HELP!', 'anim', None, None),
    'star_trail': ('060_effect/MotionBlur__Blur_BigStar03_Right', 'anim', None, None),
    'bubble_trail': ('060_effect/MotionBlur__Blur_Buble03_Right', 'anim', None, None),
    'sparkle': ('010_ui/Bonus__Star00', 'anim', None, None),
    'twinkle': ('010_ui/Bonus__Star01', 'anim', None, None),
    'hit': ('010_ui/Game__InGameEffect_AttackCount', 'anim', None, None),
    'digits': ('010_ui/Game__InGameEffect_AttackCountNum', 'glyphs', None, None),
    'win': ('010_ui/Game__Win', 'glyphs', None, None),
    'lose': ('010_ui/Game__Lose', 'glyphs', None, None),
}

# 이야기 판 몬스터(src/shared/story.ts MONSTERS 와 이름이 같아야 한다): 이름 -> (원본 코드, {동작: 원본 동작 이름}).
# 원본은 2d/070_monster/Monster__{코드}_{동작}. 한 몬스터의 동작은 모두 같은 기준점(칸 왼쪽 아래)으로 맞춰 같은 상자에 담는다.
# 졸개는 걷기(가만히 서 있을 때도 제자리 걸음)·쓰러짐, 보스는 숨쉬기(깜빡임)·화남·공격·맞음·쓰러짐·만세.
# 두 모습 보스(대왕골렘)는 변신(change)과 두 번째 모습 동작(이름 끝 2: idle2·anger2·attack2·hit2)이 더 있고,
#  쓰러짐(die)은 두 번째 모습의 것이다(원본에 나무 몸 쓰러짐이 없다). 게임에서 쓰지 않는 만세는 대왕골렘에선 뺐다(그림 한 장 크기).
# 2026-12-19: 콜라보로 보일 수 있는 몬스터는 빼고(라이선스 6조) 붐힐 기본 몬스터만 쓴다.
#  1장(붐힐마을) SM00·SM22·SM21·SM09·SM23·BM02, 2장(포레스트) SM06 도토리·SM16 꼬마 바위·SM10 민달팽이·SM15 돌장승·BM07 대왕골렘
#  (대왕골렘은 세계관 lore/30_characters.md 의 #giant-golem 이 이 그림을 가리킨다)
MONSTERS = {
    'red': ('SM00', {'walk': 'Walking_Down', 'die': 'Die'}),
    'orange': ('SM22', {'walk': 'Walking_Down', 'die': 'Die'}),
    'purple': ('SM21', {'walk': 'Walking_Down', 'die': 'Die'}),
    'slime': ('SM09', {'walk': 'Walking_Down', 'die': 'Die'}),
    'skull': ('SM23', {'walk': 'Walking_Down', 'die': 'Die'}),
    'seal': ('BM02', {'idle': 'Blink', 'anger': 'Anger', 'attack': 'AttackA', 'hit': 'HitDown', 'die': 'Die', 'hurrah': 'Hurrah'}),
    'acorn': ('SM06', {'walk': 'WalkingDown', 'die': 'Die'}),
    'pebble': ('SM16', {'walk': 'WalkingDown', 'die': 'Die'}),
    'slug': ('SM10', {'walk': 'WalkDown', 'die': 'Die'}),
    'totem': ('SM15', {'walk': 'WalkingDown', 'die': 'Out'}),
    'golem': ('BM07', {'idle': 'Blink', 'anger': 'Anger', 'attack': 'AttackDown', 'hit': 'Hit', 'change': 'ChangeEffect',
                       'idle2': 'CBlink', 'anger2': 'CAttackBefore', 'attack2': 'CAttack', 'hit2': 'CHit', 'die': 'CDie'}),
}

# 꾸미기(src/shared/deco.ts DECOS 와 id 가 같아야 한다: tests/deco.test.ts 가 확인)
# 캐릭터 장식: id -> 원본 CharDeco 코드. 코드 첫 글자가 부위: A 머리, E 등, G 손.
# 방향마다(Down·Up·Left·Right) 따로 그림이 있고, 프레임 center 는 캐릭터 레이어와 같은 기준(칸 왼쪽 아래)이라 그대로 겹치면 맞는다.
DECO_WEAR = {
    # 머리
    'wizard_hat': 'A0015', 'ribbon_hat': 'A0021', 'crown': 'A0030', 'star_bandana': 'A0051', 'straw_hat': 'A0061',
    'santa_hat': 'A0072', 'reindeer': 'A0119', 'mouse': 'A0138', 'heart_glasses': 'A0141', 'star_pal': 'A0172',
    'ice_tiara': 'A0181', 'rainbow_glasses': 'A0202', 'mini_crown': 'A0222', 'heart_band': 'A0262', 'silver_tiara': 'A0381',
    'flower_band': 'A3042', 'space_helmet': 'A3052',
    # 등
    'butterfly_blue': 'E0007', 'bear_pack': 'E0035', 'snow_wings': 'E0080', 'angel_wings': 'E0088', 'devil_wings': 'E0119',
    'neon_wings': 'E0129', 'wreath': 'E0139', 'bee_wings': 'E0147', 'butterfly_orange': 'E0166', 'lotus': 'E3017',
    'dusk_wings': 'E3033', 'night_wings': 'E3041', 'fairy_wings': 'E3049',
    # 손
    'heart_balloon': 'G0046', 'pumpkin_bat': 'G0060', 'galaxy_balloon': 'G0140', 'astronaut': 'G0183', 'jack_lantern': 'G0214',
    'bubble_pal': 'G0254', 'princess_doll': 'G0295', 'smile_balloon': 'G0310', 'frying_pan': 'G0337', 'trident': 'G0363',
    'toy_hammer': 'G3003', 'jewel_heart': 'G3030', 'lollipop': 'G3107', 'bandage_heart': 'G3131',
}
DECO_DIRS = ('down', 'up', 'left', 'right')  # 없는 방향(안경의 뒷모습 등)은 그 방향일 때 그리지 않는다
DECO_STEPS = 8
# 물풍선 장식: id -> 원본 BombDeco(키트 물풍선과 같은 4프레임)
DECO_BOMB = {
    'bomb_watermelon': 'Bomb009', 'bomb_rainbow': 'Bomb014', 'bomb_snowglobe': 'Bomb039', 'bomb_skull': 'Bomb042',
    'bomb_snowman': 'Bomb059', 'bomb_fire': 'Bomb061', 'bomb_burger': 'Bomb141', 'bomb_sun': 'Bomb158',
    'bomb_candy': 'Bomb168', 'bomb_baseball': 'Bomb200', 'bomb_flamingo': 'Bomb203', 'bomb_duck': 'Bomb237',
    'bomb_cherry': 'Bomb253', 'bomb_frog': 'Bomb320', 'bomb_squirrel': 'Bomb347', 'bomb_apple': 'Bomb504',
    'bomb_penguin': 'Bomb616',
}
# 주사위 장식: id -> 무늬로 쓸 물풍선 장식(DECO_BOMB). 붐힐 주사위(DICE, kit/icons/die*.png)를 2배로 키우고
#  빨간 몸통에 그 물풍선의 첫 프레임 몸통 무늬(dice_texture)를 입힌다(주사위의 밝고 어두운 면·모서리 빛은 살린다).
#  구르는 모습(die_roll1~3)은 무늬를 90°씩 돌려 굴러가는 것처럼. 새로 그린 그림은 없다(붐힐 그림 두 장을 합친 것)
DECO_DICE = {
    'dice_watermelon': 'bomb_watermelon', 'dice_rainbow': 'bomb_rainbow', 'dice_snowglobe': 'bomb_snowglobe',
    'dice_skull': 'bomb_skull', 'dice_snowman': 'bomb_snowman', 'dice_fire': 'bomb_fire', 'dice_burger': 'bomb_burger',
    'dice_sun': 'bomb_sun', 'dice_candy': 'bomb_candy', 'dice_baseball': 'bomb_baseball', 'dice_flamingo': 'bomb_flamingo',
    'dice_duck': 'bomb_duck', 'dice_cherry': 'bomb_cherry', 'dice_frog': 'bomb_frog', 'dice_squirrel': 'bomb_squirrel',
    'dice_apple': 'bomb_apple', 'dice_penguin': 'bomb_penguin',
}
DICE_SCALE = 2

# 이름표: id -> 원본 IDDeco(첫 프레임). 글자·로고가 든 것은 고르지 않았다
DECO_PLATE = {
    'plate_night_town': 'C0029', 'plate_gold': 'C0171', 'plate_leopard': 'C0183', 'plate_starsea': 'C0372',
    'plate_beach': 'C0379', 'plate_shooting_star': 'C0607', 'plate_night_city': 'C0656', 'plate_marine': 'C0802',
    'plate_hearts': 'C0967', 'plate_flowers': 'C1032', 'plate_rainbow': 'C0016', 'plate_autumn': 'C1087',
}


# ── 화면(UI) 조각 ──────────────────────────────────────────────────
# 붐힐 BnB 화면 그림(2d/010_ui)에서 앱 화면(로비·방·창·버튼)에 쓸 조각을 골라 public/boomhill/ui/ 에 둔다.
# 앱은 CSS border-image 로 이 조각을 늘려 버튼·판넬·창을 그린다(src/ui/pics.ts, styles.css 의 .ui-art).
# 원본 그림 속 글자(예: '확인', '바로시작')와 게임 이름이 든 그림은 쓰지 않는다: 버튼은 글자를 지운 빈 버튼으로 만든다.
UI_SRC = '2d/010_ui'
UI_MID = 4  # 9조각 그림에서 늘어나는 가운데 띠의 너비(px). 2px 무늬(점 무늬)가 이어지도록 짝수

# 빈 버튼: 이름 -> (원본, 보통 프레임, 눌림 프레임, 끝 너비, 가운데 띠 시작 x)
# 왼쪽 끝 + 가운데 띠(글자 없는 세로줄 UI_MID 개) + 오른쪽 끝을 이어 붙인다. 높이는 원본 그대로.
UI_BUTTONS = {
    'btn_blue': ('Etc__BtOk', 0, 1, 6, 12),
    'btn_orange': ('Lobby__LB_Bt_T_QuickJoinRenew', 0, 1, 11, 11),
    'btn_sky': ('Lobby__LB_Bt_T_PracticeRenew', 0, 1, 7, 8),
    'btn_green': ('GlobalUI__BtMenu', 0, 1, 4, 6),
    'btn_red': ('UX__Dlg_LB-GameOut_Bt', 0, 1, 5, 96),
    'btn_yellow': ('Etc__Dlg_OptionBt_RejectionList', 0, 1, 4, 6),
    'btn_purple': ('UXMatching__PRE_Bt_Start2', 0, 1, 11, 12),
    'btn_start': ('Prepare__PRE_Bt_Start', 0, 1, 11, 12),
    'btn_light': ('UX__Channel_Bt01', 0, 1, 4, 10),
    'btn_cyan': ('Lobby__Gametype_bt02', 0, 3, 4, 10),
    'tab': ('Lobby__LB_Tab_GameSelect', 2, 1, 6, 20),
    'tab_on': ('Lobby__LB_Tab_GameSelect', 0, 0, 6, 20),
}
# 판넬·창: 이름 -> (원본, 상자(x0,y0,x1,y1), 끝 너비, 테두리를 잘 띠 (x, y), 가운데 색을 잡을 곳 (x, y), 테두리 색)
# 원본 화면(대기실 UX__CAStage_Lobby 등)에서 상자 하나를 잘라 네 모서리·네 변만 남기고 가운데를 줄인다.
# 둥근 모서리 바깥(다른 그림이 비치는 곳)은 테두리 색이 나올 때까지 투명하게 지운다.
UI_PANELS = {
    'panel': ('UX__CAStage_Lobby', (193, 38, 791, 563), 8, (560, 300), (560, 60), (11, 56, 111)),
    'box': ('UX__CAStage_Lobby', (218, 48, 378, 111), 6, (300, 80), (300, 80), (1, 158, 227)),
    'well': ('UX__CAStage_Lobby', (211, 119, 773, 385), 9, (300, 160), (300, 160), (4, 65, 146)),
    'cell': ('UX__CAStage_Lobby', (218, 125, 490, 206), 6, (350, 165), (350, 165), (11, 46, 138)),
    'chat': ('UX__CAStage_Lobby', (210, 422, 774, 521), 4, (500, 470), (500, 470), (0, 77, 169)),
    'bar': ('UX__CAStage_Lobby', (215, 2, 770, 27), 4, (500, 14), (500, 14), (35, 146, 238)),
    'input': ('UX__CAStage_Lobby', (247, 524, 355, 550), 3, (300, 537), (300, 537), (26, 136, 233)),
    'dlg': ('Etc__Dlg_Notice_NoBt', (0, 0, 320, 215), 10, (200, 15), (200, 12), (0, 45, 74)),
}
# 바둑판 무늬 바닥(방 화면 아래쪽, 24px 마다 되풀이): 이름 -> (원본, 자를 곳)
UI_TILES = {'checker': ('Prepare__CAStage_1', (2, 570, 26, 594))}
# 아이콘·작은 그림: 이름 -> (원본, 프레임[, 자를 곳]). 프레임 번호의 뜻은 원본 json 의 role(normal·pressed·checked…)
UI_ICONS = {
    'close': ('UX__Dlg_Notice_Close_Bt', 0), 'close_down': ('UX__Dlg_Notice_Close_Bt', 1),
    'back': ('GlobalUI__BtBack', 0), 'back_down': ('GlobalUI__BtBack', 1),
    'exit': ('GlobalUI__BtExit', 0), 'exit_down': ('GlobalUI__BtExit', 1),
    'left': ('Etc__BtLeft', 0), 'right': ('Etc__BtRight', 0),
    'check': ('Etc__BtCheckBox', 0), 'check_on': ('Etc__BtCheckBox', 3),
    'help': ('UXMatching__Bt_Help', 0), 'refresh': ('UXMatching__Refresh_Bt', 0),
    'rank': ('UXMatching__Bt_rank', 0), 'person': ('Lobby__LB_Bt_RoomInfo', 0),
    'speaker': ('Dialog__SpeakerIcon_all', 0), 'crown': ('Game__Kill_Crown', 0),
    'slot': ('Prepare__PRE_Bt_Slot-Close', 0), 'slot_x': ('Prepare__PRE_Bt_Slot-Open', 0),
    'team_red': ('Prepare__PRE_SelTeam-Basic00', 0), 'team_blue': ('Prepare__PRE_SelTeam-Basic05', 0),
    'levelup': ('UXMatching__LevelUp', 0),
    # 덤비기 순간 판 위 상대 머리에: '위험!' 글자, 빨간 아래 화살표
    'danger': ('Game__NoticeDangerTile', 0), 'arrow_down': ('Game__StartIndicator', 0),
    # 덤비기·지나가기 버튼에서 튀어나오는 캐릭터 그림: 로비 '협공배틀'·'일반모드' 카드의 밝은 장면(3)에서
    # 위쪽 원본 글자 띠와 반짝이 띠 아래의 그림 칸만 자른다(원본 글자는 쓰지 않는다)
    'pick_fight': ('Lobby__Battle_bt01', 3, (11, 71, 120, 173)), 'pick_pass': ('Lobby__Normal_bt01', 3, (11, 71, 120, 173)),
}
# 큰 그림(배경·띠 그림): 이름 -> (원본, 자를 곳 또는 None). 반투명 그림자(테두리 밖)는 지운다.
# 게임 이름 글자가 든 Matching_Back06·07 은 쓰지 않는다
UI_ART = {
    'hero': ('UX__LeftSideUI_Img_BG', (5, 41, 166, 183)),
    'scene1': ('UXMatching__Matching_Back01', None), 'scene2': ('UXMatching__Matching_Back02', None),
    'scene3': ('UXMatching__Matching_Back03', None), 'scene4': ('UXMatching__Matching_Back04', None),
    'scene5': ('UXMatching__Matching_Back05', None),
    'training': ('MyInfo__MP_Back_CH_STraining', None),
}
# 글자 그림: 원본의 글자 프레임(W, I, N, !! …)을 이어 붙여 한 낱말로
UI_WORDS = {'word_win': 'Game__Win', 'word_lose': 'Game__Lose', 'word_draw': 'Game__Draw', 'word_start': 'Game__Start'}


def ui_sources():
    return sorted({src for src, *_ in [*UI_BUTTONS.values(), *UI_PANELS.values(), *UI_TILES.values(),
                                        *UI_ICONS.values(), *UI_ART.values()]} | set(UI_WORDS.values()))


def ui_frame(bnb_dir, src, index, Image):
    base = os.path.join(bnb_dir, UI_SRC, src)
    with open(base + '.json', encoding='utf-8') as f:
        frames = [fr for fr in json.load(f)['frames'] if fr.get('w')]
    fr = frames[min(index, len(frames) - 1)]
    return Image.open(base + '.png').convert('RGBA').crop((fr['x'], fr['y'], fr['x'] + fr['w'], fr['y'] + fr['h']))


def ui_button(img, cap, mid_x, Image):
    w, h = img.size
    out = Image.new('RGBA', (cap * 2 + UI_MID, h))
    out.paste(img.crop((0, 0, cap, h)), (0, 0))
    out.paste(img.crop((mid_x, 0, mid_x + UI_MID, h)), (cap, 0))
    out.paste(img.crop((w - cap, 0, w, h)), (cap + UI_MID, 0))
    return out


def ui_panel(img, box, cap, band, center, edge, Image):
    """상자를 잘라 (끝 + 가운데 띠 + 끝) x (끝 + 가운데 띠 + 끝) 크기의 9조각 그림으로 줄인다."""
    x0, y0, x1, y1 = box
    bx, by = band
    cx, cy = center
    n = cap * 2 + UI_MID

    def mx(x, mid):
        return x0 + x if x < cap else (mid + x - cap if x < cap + UI_MID else x1 - (n - x))

    def my(y, mid):
        return y0 + y if y < cap else (mid + y - cap if y < cap + UI_MID else y1 - (n - y))
    src = img.load()
    out = Image.new('RGBA', (n, n))
    po = out.load()
    for y in range(n):
        for x in range(n):
            inner = cap <= x < cap + UI_MID and cap <= y < cap + UI_MID
            po[x, y] = src[mx(x, cx), my(y, cy)] if inner else src[mx(x, bx), my(y, by)]

    # 둥근 모서리 바깥 지우기: 모서리 끝 줄마다 바깥에서 안쪽으로 테두리 색이 나올 때까지 투명하게
    def near(p):
        return sum(abs(p[i] - edge[i]) for i in range(3)) <= 70
    for fy in (False, True):
        for fx in (False, True):
            for j in range(cap):
                y = n - 1 - j if fy else j
                for i in range(cap):
                    x = n - 1 - i if fx else i
                    if near(po[x, y]):
                        break
                    po[x, y] = (0, 0, 0, 0)
    return out


def ui_word(bnb_dir, src, Image):
    base = os.path.join(bnb_dir, UI_SRC, src)
    with open(base + '.json', encoding='utf-8') as f:
        frames = [fr for fr in json.load(f)['frames'] if fr.get('w')]
    sheet = Image.open(base + '.png').convert('RGBA')
    letters = []
    for fr in frames:
        letter = sheet.crop((fr['x'], fr['y'], fr['x'] + fr['w'], fr['y'] + fr['h']))
        bbox = letter.getbbox()
        if bbox:
            letters.append(letter.crop((bbox[0], 0, bbox[2], letter.height)))
    out = Image.new('RGBA', (sum(im.width for im in letters), max(im.height for im in letters)))
    x = 0
    for im in letters:
        out.paste(im, (x, 0), im)
        x += im.width
    return out


def build_ui(bnb_dir, out_dir, Image):
    ui_dir = os.path.join(out_dir, 'ui')
    os.makedirs(ui_dir, exist_ok=True)
    meta = {'buttons': {}, 'panels': {}, 'tiles': [], 'icons': [], 'art': [], 'words': []}
    for name, (src, normal, down, cap, mid_x) in UI_BUTTONS.items():
        for suffix, index in (('', normal), ('_down', down)):
            ui_button(ui_frame(bnb_dir, src, index, Image), cap, mid_x, Image).save(os.path.join(ui_dir, f'{name}{suffix}.png'), optimize=True)
        meta['buttons'][name] = {'cap': cap, 'h': ui_frame(bnb_dir, src, normal, Image).height}
    for name, (src, box, cap, band, center, edge) in UI_PANELS.items():
        img = Image.open(os.path.join(bnb_dir, UI_SRC, src + '.png')).convert('RGBA')
        ui_panel(img, box, cap, band, center, edge, Image).save(os.path.join(ui_dir, f'{name}.png'), optimize=True)
        meta['panels'][name] = {'cap': cap}
    for name, (src, box) in UI_TILES.items():
        Image.open(os.path.join(bnb_dir, UI_SRC, src + '.png')).convert('RGBA').crop(box).save(os.path.join(ui_dir, f'{name}.png'), optimize=True)
        meta['tiles'].append(name)
    for name, (src, index, *box) in UI_ICONS.items():
        img = ui_frame(bnb_dir, src, index, Image)
        (img.crop(box[0]) if box else img).save(os.path.join(ui_dir, f'{name}.png'), optimize=True)
        meta['icons'].append(name)
    for name, (src, box) in UI_ART.items():
        img = ui_frame(bnb_dir, src, 0, Image)
        img = img.crop(box) if box else img
        solid = img.getchannel('A').point(lambda v: 255 if v >= 200 else 0)
        img = Image.composite(img, Image.new('RGBA', img.size), solid)
        img.save(os.path.join(ui_dir, f'{name}.png'), optimize=True)
        meta['art'].append(name)
    for name, src in UI_WORDS.items():
        ui_word(bnb_dir, src, Image).save(os.path.join(ui_dir, f'{name}.png'), optimize=True)
        meta['words'].append(name)
    return meta


def list_paths():
    print(f'/{UI_SRC}/index.json')
    for src in ui_sources():
        print(f'/{UI_SRC}/{src}.png')
        print(f'/{UI_SRC}/{src}.json')
    for code in BOMBERS.values():
        for action in BOMBER_ACTIONS.values():
            print(f'/2d/020_bomber/Character__{code}-{action}*')
    for src in [*ICONS.values(), DICE_SRC]:
        print(f'/2d/{src}.png')
        print(f'/2d/{src}.json')
    for src, _ in MAP.values():
        print(f'/2d/040_tile/{src}.png')
        print(f'/2d/040_tile/{src}.json')
    for src, *_ in FX.values():
        print(f'/2d/{src}.png')
        print(f'/2d/{src}.json')
    for code, acts in MONSTERS.values():
        for act in acts.values():
            print(f'/2d/070_monster/Monster__{code}_{act}.png')
            print(f'/2d/070_monster/Monster__{code}_{act}.json')
    for code in DECO_WEAR.values():
        print(f'/2d/030_avatar/CharDeco__CharDeco_{code}*')
    for code in DECO_BOMB.values():
        print(f'/2d/030_avatar/BombDeco__{code}.png')
        print(f'/2d/030_avatar/BombDeco__{code}.json')
    for code in DECO_PLATE.values():
        print(f'/2d/030_avatar/IDDeco__IDDeco_{code}.png')
        print(f'/2d/030_avatar/IDDeco__IDDeco_{code}.json')


def atlas_frames(base, Image):
    """원본 아틀라스의 빈 아닌 프레임: {index: (그림, center)}와 애니메이션 목록"""
    with open(base + '.json', encoding='utf-8') as f:
        atlas = json.load(f)
    sheet = Image.open(base + '.png').convert('RGBA')
    frames = {}
    for fr in atlas['frames']:
        if fr.get('empty') or not fr.get('w'):
            continue
        frames[fr['index']] = (sheet.crop((fr['x'], fr['y'], fr['x'] + fr['w'], fr['y'] + fr['h'])), fr.get('center') or {'x': 0, 'y': fr['h'] - 1})
    return frames, atlas.get('animations') or []


def map_piece(bnb_dir, src, kind, Image):
    """지형 조각 하나: 같은 크기 프레임 목록과 정보(w, h, 애니메이션)"""
    frames, anims = atlas_frames(os.path.join(bnb_dir, '2d', '040_tile', src), Image)
    first = min(frames)
    if kind == 'ground':
        im = frames[first][0]
        if im.size != (CELL, CELL):
            im = im.resize((CELL, CELL), Image.NEAREST)
        return [im], {'w': CELL, 'h': CELL}
    if kind == 'canal':
        # 40x80 물길(위 둑 0~21, 물 22~63, 아래 둑 64~79)을 40x40 으로: 둑은 살리고 물을 줄인다
        im = frames[first][0]
        out = Image.new('RGBA', (CELL, CELL), (0, 0, 0, 0))
        out.paste(im.crop((0, 8, CELL, 22)), (0, 0))     # 위 둑 14
        out.paste(im.crop((0, 30, CELL, 44)), (0, 14))   # 물 14
        out.paste(im.crop((0, 64, CELL, 76)), (0, 28))   # 아래 둑 12
        return [out], {'w': CELL, 'h': CELL}
    order, ms = [first], [1000]
    if kind == 'anim' and anims:
        a = max(anims, key=lambda x: len(x['frames']))
        order = [i for i in a['frames'] if i in frames]
        # 원본 컨베이어는 30ms 라 너무 빨라 보인다: 80ms 아래는 80ms 로
        ms = [max(m or 100, 80) for m in a['frame_ms']][:len(order)]
    return align_frames(frames, order, ms, kind == 'anim', Image)


def align_frames(frames, order, ms, animate, Image):
    """프레임마다 center 로 같은 기준점에 맞춰 그린 뒤, 모든 프레임을 담는 공통 상자로 자른다"""
    A = 400
    canvases = {}
    for i in sorted(set(order)):
        im, c = frames[i]
        cv = Image.new('RGBA', (A * 2, A * 2), (0, 0, 0, 0))
        cv.alpha_composite(im, (A - c['x'], A + CELL - 1 - c['y']))
        canvases[i] = cv
    boxes = [cv.getbbox() for cv in canvases.values() if cv.getbbox()]
    x0, y0 = min(b[0] for b in boxes), min(b[1] for b in boxes)
    x1, y1 = max(b[2] for b in boxes), max(b[3] for b in boxes)
    uniq = sorted(canvases)
    ims = [canvases[i].crop((x0, y0, x1, y1)) for i in uniq]
    info = {'w': x1 - x0, 'h': y1 - y0}
    if animate and len(uniq) > 1:
        info['anim'] = {'frames': [uniq.index(i) for i in order], 'frame_ms': ms}
    return ims, info


def pack_atlas(cells, sheet_w, Image):
    """(키, 그림, 늘리기) 목록을 한 장에 줄줄이 담고 Phaser 아틀라스(JSON hash) frames 를 돌려준다.
    늘리기(extrude): 가장자리 1px 을 바깥으로 늘려 확대해 그릴 때 이음매가 보이지 않게 한다."""
    pad = 2
    x = y = row_h = 0
    placed = []
    for key, im, extrude in cells:
        w, h = im.width + pad * 2, im.height + pad * 2
        if x + w > sheet_w:
            x, y, row_h = 0, y + row_h, 0
        placed.append((key, im, extrude, x + pad, y + pad))
        x += w
        row_h = max(row_h, h)
    sheet = Image.new('RGBA', (sheet_w, y + row_h), (0, 0, 0, 0))
    frames = {}
    for key, im, extrude, px, py in placed:
        if extrude:
            big = im.resize((im.width + 2, im.height + 2), Image.NEAREST)
            big.paste(im, (1, 1))
            big.paste(im.crop((0, 0, im.width, 1)), (1, 0))
            big.paste(im.crop((0, im.height - 1, im.width, im.height)), (1, im.height + 1))
            big.paste(big.crop((1, 0, 2, im.height + 2)), (0, 0))
            big.paste(big.crop((im.width, 0, im.width + 1, im.height + 2)), (im.width + 1, 0))
            sheet.paste(big, (px - 1, py - 1))
        else:
            sheet.paste(im, (px, py))
        frames[key] = {'frame': {'x': px, 'y': py, 'w': im.width, 'h': im.height}, 'rotated': False, 'trimmed': False,
                       'spriteSourceSize': {'x': 0, 'y': 0, 'w': im.width, 'h': im.height}, 'sourceSize': {'w': im.width, 'h': im.height}}
    return sheet, frames


def write_atlas(out_dir, name, sheet, frames, pieces):
    sheet.save(os.path.join(out_dir, f'{name}.png'), optimize=True)
    with open(os.path.join(out_dir, f'{name}.json'), 'w', encoding='utf-8') as f:
        json.dump({'frames': frames, 'meta': {'image': f'{name}.png', 'size': {'w': sheet.width, 'h': sheet.height}, 'scale': 1},
                   'pieces': pieces}, f, ensure_ascii=False, indent=1)


def build_map(bnb_dir, out_dir, Image):
    """지형 조각을 한 장(map.png)에 모으고 Phaser 아틀라스 JSON(map.json, frames 키: '이름:번호')을 쓴다.
    바닥 조각은 가장자리를 늘려(extrude) 확대해 그릴 때 이음매가 보이지 않게 한다."""
    pieces, cells = {}, []
    for name, (src, kind) in MAP.items():
        ims, info = map_piece(bnb_dir, src, kind, Image)
        info['frames'] = len(ims)
        pieces[name] = info
        for i, im in enumerate(ims):
            cells.append((f'{name}:{i}', im, kind in ('ground', 'canal')))
    sheet, frames = pack_atlas(cells, MAP_SHEET_W, Image)
    write_atlas(out_dir, 'map', sheet, frames, pieces)
    return len(pieces), sheet.size


def build_fx(bnb_dir, out_dir, Image):
    """전투 연출 그림을 한 장(fx.png)에 모은다. frames 키: '이름:번호'.
    pieces: anim 은 {w, h, frames, anim{frames, frame_ms}}, glyphs 는 {frames, sizes[[w, h]...]}"""
    pieces, cells = {}, []
    for name, (src, kind, order, ms) in FX.items():
        frames, anims = atlas_frames(os.path.join(bnb_dir, '2d', src), Image)
        if kind == 'glyphs':
            ims = [frames[i][0] for i in sorted(frames)]
            info = {'sizes': [[im.width, im.height] for im in ims]}
        else:
            if order is None:
                if anims:
                    a = max(anims, key=lambda x: len(x['frames']))
                    order = [i for i in a['frames'] if i in frames]
                    ms = [m or 100 for m in a['frame_ms']][:len(order)]
                else:
                    order = sorted(frames)
                    ms = [80] * len(order)
            ims, info = align_frames(frames, order, ms, True, Image)
        info['frames'] = len(ims)
        pieces[name] = info
        for i, im in enumerate(ims):
            cells.append((f'{name}:{i}', im, False))
    sheet, frames = pack_atlas(cells, MAP_SHEET_W, Image)
    write_atlas(out_dir, 'fx', sheet, frames, pieces)
    return len(pieces), sheet.size


MON_SHEET_W = 2048


def build_mon(bnb_dir, out_dir, Image):
    """이야기 판 몬스터를 한 장(mon.png)에 모은다. frames 키: '몬스터_동작:번호'.
    pieces[몬스터]: {w, h, foot{x, y}(칸 바닥 가운데의 상자 안 자리), stand{x, y, w, h}(서 있는 모습의 발밑 가운데와 크기),
    anims{동작: {frames, frame_ms, count}}}. 두 모습 보스는 두 번째 모습 얼굴 mon/{몬스터}2.png 도 만든다.
    한 몬스터의 모든 동작은 같은 상자(w×h)라 동작을 바꿔도 제자리에 있다. 얼굴 그림은 mon/{몬스터}.png.
    한 장에는 프레임마다 그려진 곳만 잘라 담는다(아틀라스 trimmed: spriteSourceSize 가 상자 안 자리, sourceSize 가 상자 크기).
    Phaser 는 잘린 프레임도 상자 크기 그대로 그리므로 기준점(origin)은 상자 기준 그대로다. 큰 보스(대왕골렘 70여 장)도 한 장에 들어간다."""
    A = 400
    pieces, cells, trims = {}, [], {}
    os.makedirs(os.path.join(out_dir, 'mon'), exist_ok=True)
    for name, (code, acts) in MONSTERS.items():
        canv, orders = {}, {}
        for act, src in acts.items():
            frames, anims = atlas_frames(os.path.join(bnb_dir, '2d', '070_monster', f'Monster__{code}_{src}'), Image)
            order, ms = longest_anim(frames, anims)
            orders[act] = (order, ms)
            for i in sorted(set(order)):
                im, c = frames[i]
                cv = Image.new('RGBA', (A * 2, A * 2), (0, 0, 0, 0))
                cv.alpha_composite(im, (A - c['x'], A + CELL - 1 - c['y']))
                canv[(act, i)] = cv
        boxes = [cv.getbbox() for cv in canv.values() if cv.getbbox()]
        x0, y0 = min(b[0] for b in boxes), min(b[1] for b in boxes)
        x1, y1 = max(b[2] for b in boxes), max(b[3] for b in boxes)
        info = {'w': x1 - x0, 'h': y1 - y0, 'foot': {'x': A + CELL // 2 - x0, 'y': A + CELL - 1 - y0}, 'anims': {}}
        # 서 있는 모습(첫 동작: 걷기·숨쉬기)이 실제로 그려진 곳. 큰 보스는 원본 기준점이 몸 가운데가 아니라 이것으로 세운다
        first = next(iter(acts))
        sb = [canv[(first, i)].getbbox() for i in sorted(set(orders[first][0]))]
        sb = [b for b in sb if b]
        sx0, sy0, sx1, sy1 = min(b[0] for b in sb), min(b[1] for b in sb), max(b[2] for b in sb), max(b[3] for b in sb)
        info['stand'] = {'x': (sx0 + sx1) // 2 - x0, 'y': sy1 - y0, 'w': sx1 - sx0, 'h': sy1 - sy0}
        # 앱 화면(이야기 지도·대사 창)에 쓰는 얼굴 그림: 첫 동작의 첫 프레임, 그려진 곳만
        canv[(first, orders[first][0][0])].crop((sx0, sy0, sx1, sy1)).save(os.path.join(out_dir, 'mon', f'{name}.png'), optimize=True)
        if 'idle2' in acts:
            # 두 번째 모습 얼굴(mon/{몬스터}2.png): 두 번째 모습 숨쉬기의 첫 프레임, 그려진 곳만
            cv2 = canv[('idle2', orders['idle2'][0][0])]
            cv2.crop(cv2.getbbox()).save(os.path.join(out_dir, 'mon', f'{name}2.png'), optimize=True)
        for act, (order, ms) in orders.items():
            uniq = sorted(set(order))
            for k, i in enumerate(uniq):
                box = canv[(act, i)].crop((x0, y0, x1, y1))
                bb = box.getbbox() or (0, 0, 1, 1)
                cells.append((f'{name}_{act}:{k}', box.crop(bb), False))
                trims[f'{name}_{act}:{k}'] = (bb[0], bb[1], box.width, box.height)
            info['anims'][act] = {'frames': [uniq.index(i) for i in order], 'frame_ms': ms, 'count': len(uniq)}
        pieces[name] = info
    # 키 큰 프레임부터 줄줄이(빈 곳이 적다). 보스 그림이 많아 폭은 2048(세로가 휴대폰 텍스처 한계 4096 을 넘지 않게)
    cells.sort(key=lambda c: (-c[1].height, c[0]))
    sheet, frames = pack_atlas(cells, MON_SHEET_W, Image)
    for key, (tx, ty, bw, bh) in trims.items():
        f = frames[key]
        f['trimmed'] = True
        f['spriteSourceSize'] = {'x': tx, 'y': ty, 'w': f['frame']['w'], 'h': f['frame']['h']}
        f['sourceSize'] = {'w': bw, 'h': bh}
    write_atlas(out_dir, 'mon', sheet, frames, pieces)
    return len(pieces), sheet.size


def longest_anim(frames, anims):
    """그 그림의 가장 긴 애니메이션 순서와 ms(없으면 프레임 번호 순서, 150ms)"""
    if anims:
        a = max(anims, key=lambda x: len(x['frames']))
        order = [i for i in a['frames'] if i in frames]
        if order:
            return order, [m or 150 for m in a['frame_ms']][:len(order)] + [150] * max(0, len(order) - len(a['frame_ms']))
    order = sorted(frames)
    return order, [150] * len(order)


def build_deco(bnb_dir, out_dir, Image):
    """꾸미기 그림(public/boomhill/deco/)과 정보(deco.json).

    wear(캐릭터 장식) deco/wear/{id}.png: 방향마다 한 줄. 프레임은 [x, y, w, h, dx, dy] — (dx, dy)는 캐릭터가 선 칸의
      왼쪽 위에서 본 프레임 왼쪽 위(키트 offset 과 같은 기준). seq 는 프레임 번호 순서, ms 는 단계별 시간.
    bomb(물풍선 장식) deco/bomb/{id}.png: 키트 물풍선(kit.json effects.balloon)과 같은 형식(같은 크기 프레임, offset, idle 애니메이션)
    plate(이름표) deco/plate/{id}.png: 첫 프레임
    dice(주사위) deco/dice/{id}_{die|die_roll1~3}.png: 기본 주사위(kit/icons/die*.png, 먼저 만들어 둔다)와 같은 이름의 네 장(DECO_DICE)
    icon deco/icon/{id}.png: 상점 목록 그림(장식은 정면 첫 프레임, 물풍선은 첫 프레임, 이름표는 이름표 그림, 주사위는 멈춘 모습)
    """
    avatar = os.path.join(bnb_dir, '2d', '030_avatar')
    for sub in ('wear', 'bomb', 'plate', 'dice', 'icon'):
        os.makedirs(os.path.join(out_dir, 'deco', sub), exist_ok=True)
    names = os.listdir(avatar)
    out = {'wear': {}, 'bomb': {}, 'plate': {}, 'dice': {}}
    bomb_first = {}

    for did, code in DECO_WEAR.items():
        dirs, rows = {}, []
        for d in DECO_DIRS:
            # 방향 이름은 원본마다 대소문자가 다르다(Down, down)
            hit = next((n[:-5] for n in names if n.lower() == f'chardeco__chardeco_{code}{d}.json'.lower()), None)
            if not hit:
                continue
            frames, anims = atlas_frames(os.path.join(avatar, hit), Image)
            if not frames:
                continue
            order, ms = longest_anim(frames, anims)
            # 캐릭터 동작 한 바퀴(걷기 4~8프레임)에 맞춰 앞의 DECO_STEPS 단계만 쓴다(용량)
            order, ms = order[:DECO_STEPS], ms[:DECO_STEPS]
            uniq = sorted(set(order))
            rows.append((d, [frames[i] for i in uniq], [uniq.index(i) for i in order], ms))
        if not rows:
            raise SystemExit(f'{code}: 꾸미기 그림이 없습니다(fetch.sh 를 다시 실행하세요)')
        width = max(sum(im.width + 2 for im, _ in ims) for _, ims, _, _ in rows)
        height = sum(max(im.height for im, _ in ims) + 2 for _, ims, _, _ in rows)
        sheet = Image.new('RGBA', (width, height), (0, 0, 0, 0))
        y = 0
        for d, ims, seq, ms in rows:
            x, fl = 0, []
            for im, c in ims:
                sheet.paste(im, (x, y))
                fl.append([x, y, im.width, im.height, -c['x'], CELL - 1 - c['y']])
                x += im.width + 2
            y += max(im.height for im, _ in ims) + 2
            dirs[d] = {'frames': fl, 'seq': seq, 'ms': ms}
        sheet.save(os.path.join(out_dir, 'deco', 'wear', f'{did}.png'), optimize=True)
        front = dirs.get('down') or next(iter(dirs.values()))
        fx, fy, fw, fh = front['frames'][front['seq'][0]][:4]
        sheet.crop((fx, fy, fx + fw, fy + fh)).save(os.path.join(out_dir, 'deco', 'icon', f'{did}.png'), optimize=True)
        out['wear'][did] = {'file': f'deco/wear/{did}.png', 'part': {'A': 'head', 'E': 'back', 'G': 'hand'}[code[0]], 'dirs': dirs}

    A = 400
    for did, code in DECO_BOMB.items():
        frames, anims = atlas_frames(os.path.join(avatar, f'BombDeco__{code}'), Image)
        order, ms = longest_anim(frames, anims)
        uniq = sorted(set(order))
        canvases = []
        for i in uniq:
            im, c = frames[i]
            cv = Image.new('RGBA', (A * 2, A * 2), (0, 0, 0, 0))
            cv.alpha_composite(im, (A - c['x'], A + CELL - 1 - c['y']))
            canvases.append(cv)
        boxes = [cv.getbbox() for cv in canvases if cv.getbbox()]
        x0, y0 = min(b[0] for b in boxes), min(b[1] for b in boxes)
        x1, y1 = max(b[2] for b in boxes), max(b[3] for b in boxes)
        fw, fh = x1 - x0, y1 - y0
        sheet = Image.new('RGBA', (fw * len(canvases), fh), (0, 0, 0, 0))
        for k, cv in enumerate(canvases):
            sheet.paste(cv.crop((x0, y0, x1, y1)), (k * fw, 0))
        sheet.save(os.path.join(out_dir, 'deco', 'bomb', f'{did}.png'), optimize=True)
        frames[uniq[0]][0].save(os.path.join(out_dir, 'deco', 'icon', f'{did}.png'), optimize=True)
        bomb_first[did] = frames[uniq[0]][0]
        out['bomb'][did] = {'file': f'deco/bomb/{did}.png', 'frame_w': fw, 'frame_h': fh, 'columns': len(canvases), 'frame_count': len(canvases),
                            'offset': {'x': x0 - A, 'y': y0 - A},
                            'animations': {'idle': {'frames': [uniq.index(i) for i in order], 'frame_ms': [max(m, 120) for m in ms], 'loop': True}}}

    for did, code in DECO_PLATE.items():
        frames, _ = atlas_frames(os.path.join(avatar, f'IDDeco__IDDeco_{code}'), Image)
        im = frames[min(frames)][0]
        im.save(os.path.join(out_dir, 'deco', 'plate', f'{did}.png'), optimize=True)
        shutil.copyfile(os.path.join(out_dir, 'deco', 'plate', f'{did}.png'), os.path.join(out_dir, 'deco', 'icon', f'{did}.png'))
        out['plate'][did] = {'file': f'deco/plate/{did}.png', 'w': im.width, 'h': im.height}

    dies = {name: Image.open(os.path.join(out_dir, 'kit', 'icons', f'{name}.png')).convert('RGBA') for name in DICE}
    turn = {'die': 0, 'die_roll1': 90, 'die_roll2': 180, 'die_roll3': 270}
    for did, bomb in DECO_DICE.items():
        size = max(max(im.size) for im in dies.values()) * DICE_SCALE
        tex, light = dice_texture(bomb_first[bomb], size, Image)
        for name, die in dies.items():
            dressed_die(die, tex.rotate(turn[name]), light, Image).save(os.path.join(out_dir, 'deco', 'dice', f'{did}_{name}.png'), optimize=True)
        shutil.copyfile(os.path.join(out_dir, 'deco', 'dice', f'{did}_die.png'), os.path.join(out_dir, 'deco', 'icon', f'{did}.png'))
        out['dice'][did] = {'dir': 'deco/dice/', 'from': bomb}

    with open(os.path.join(out_dir, 'deco.json'), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    return {k: len(v) for k, v in out.items()}


DICE_CROP = 0.85  # 물풍선 몸통의 이만큼(가운데)을 주사위 면에 채운다: 둥근 테두리가 빠져 정육면체로 보이고, 무늬(얼굴 등)는 남는다


def dice_texture(ball, size, Image):
    """주사위에 입힐 무늬(size x size): 물풍선 그림의 몸통(가장 넓은 줄·칸들)의 가운데 DICE_CROP 만큼을 오려
    가까운 픽셀로 늘린다. 빈 곳(투명)은 몸통의 평균 색. light: 밝은 무늬인지(그러면 주사위 눈을 어둡게)"""
    px = ball.load()
    solid = [[px[x, y][3] >= 200 for x in range(ball.width)] for y in range(ball.height)]
    rows = [sum(r) for r in solid]
    cols = [sum(solid[y][x] for y in range(ball.height)) for x in range(ball.width)]
    ys = [y for y, n in enumerate(rows) if n >= max(rows) * 0.6]
    xs = [x for x, n in enumerate(cols) if n >= max(cols) * 0.6]
    cx, cy = (min(xs) + max(xs) + 1) / 2, (min(ys) + max(ys) + 1) / 2
    w = max(8, round(min(max(xs) - min(xs) + 1, max(ys) - min(ys) + 1) * DICE_CROP))
    x0, y0 = round(cx - w / 2), round(cy - w / 2)
    tex = Image.new('RGBA', (w, w), (0, 0, 0, 0))
    tex.paste(ball, (-x0, -y0))
    tp = tex.load()
    body = [tp[x, y] for y in range(w) for x in range(w) if tp[x, y][3] >= 200]
    avg = tuple(sum(p[i] for p in body) // len(body) for i in range(3))
    for y in range(w):
        for x in range(w):
            if tp[x, y][3] < 200:
                tp[x, y] = avg + (255,)
    lum = sum(0.3 * p[0] + 0.59 * p[1] + 0.11 * p[2] for p in body) / len(body)
    return tex.resize((size, size), Image.NEAREST), lum > 165


def dressed_die(die, tex, light, Image):
    """붐힐 주사위(빨강)를 DICE_SCALE 배로 키우고 빨간 몸통을 무늬로 바꾼다. 몸통의 밝기·옅은 정도(면·모서리 빛)는
    recolor_red 와 같은 식으로 살린다. 흰 눈은 그대로, 밝은 무늬면 무늬의 어두운 색으로"""
    big = die.resize((die.width * DICE_SCALE, die.height * DICE_SCALE), Image.NEAREST)
    out = Image.new('RGBA', tex.size, (0, 0, 0, 0))
    ox, oy = (tex.width - big.width) // 2, (tex.height - big.height) // 2
    bp, tp, op = big.load(), tex.load(), out.load()
    for y in range(big.height):
        for x in range(big.width):
            r, g, b, a = bp[x, y]
            if not a:
                continue
            t = tp[x + ox, y + oy]
            if min(r, g, b) > 150:
                k = min(r, g, b) / 246
                op[x + ox, y + oy] = tuple(round(c * 0.35 * k) for c in t[:3]) + (a,) if light else (r, g, b, a)
                continue
            v, lt = r / 255, min(g, b) / r
            op[x + ox, y + oy] = tuple(round(min(255, c * v * (1 - lt) + 255 * v * lt)) for c in t[:3]) + (a,)
    return out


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
            adjust = base.endswith('Adjust')
            for fr in atlas['frames']:
                parts = per_index.setdefault(fr['index'], [])  # 빈 프레임도 깜빡임 연출에 쓰이므로 남긴다
                if fr.get('empty') or not fr.get('w'):
                    continue
                parts.append((sheet.crop((fr['x'], fr['y'], fr['x'] + fr['w'], fr['y'] + fr['h'])), fr['center'], adjust))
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
            # 팀 색 표시: 같은 순서로 덮되 팀 색 레이어는 흰색, 나머지는 검은색으로 칠한다
            mask = Image.new('RGBA', (ANCHOR * 2, ANCHOR * 2), (0, 0, 0, 0))
            for crop, c, adjust in parts:
                pos = (ANCHOR - c['x'], ANCHOR - c['y'])
                canvas.alpha_composite(crop, pos)
                solid = Image.new('RGBA', crop.size, (255, 255, 255, 255) if adjust else (0, 0, 0, 255))
                solid.putalpha(crop.getchannel('A'))
                mask.alpha_composite(solid, pos)
            frames[index] = (canvas, mask)
        order = [i for i in (seq['frames'] if seq else sorted(frames)) if i in frames]
        ms = [m or 100 for m in (seq['frame_ms'] if seq else [100] * len(order))][:len(order)]
        actions[kit_name] = (frames, order, ms, [i for i in release['frames'] if i in frames] if release else None)

    # 모든 프레임을 담는 공통 크기
    boxes = [im.getbbox() for frames, _, _, _ in actions.values() for im, _ in frames.values()]
    boxes = [b for b in boxes if b]
    x0, y0 = min(b[0] for b in boxes), min(b[1] for b in boxes)
    x1, y1 = max(b[2] for b in boxes), max(b[3] for b in boxes)
    fw, fh = x1 - x0, y1 - y0
    tiles, masks, animations = [], [], {}
    def add(pair):
        im, mask = pair
        tiles.append(im.crop((x0, y0, x1, y1)))
        # 보이는 픽셀 가운데 팀 색 레이어가 맨 위인 정도(0~255)
        m = mask.crop((x0, y0, x1, y1))
        masks.append(Image.composite(m.getchannel('R'), Image.new('L', m.size, 0), m.getchannel('A').point(lambda a: 255 if a else 0)))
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
    team = Image.new('L', sheet.size, 0)
    for i, im in enumerate(tiles):
        sheet.paste(im, ((i % SHEET_COLUMNS) * fw, (i // SHEET_COLUMNS) * fh))
        team.paste(masks[i], ((i % SHEET_COLUMNS) * fw, (i // SHEET_COLUMNS) * fh))
    # 키트 offset: 칸 왼쪽 위에서 본 프레임 왼쪽 위. 기준점은 칸 왼쪽, 맨 아랫줄(위에서 CELL-1)
    meta = {
        'frame_w': fw, 'frame_h': fh, 'columns': SHEET_COLUMNS, 'frame_count': len(tiles),
        'offset': {'x': x0 - ANCHOR, 'y': y0 - ANCHOR + CELL - 1}, 'animations': animations,
    }
    return sheet, meta, team


def sole_lift(sheet, meta):
    """서 있을 때(idle_down) 발바닥이 칸 아래쪽보다 몇 px 위에 있는지. 그림자·받침을 발에 맞추는 데 쓴다"""
    i = meta['animations']['idle_down']['frames'][0]
    fw, fh, cols = meta['frame_w'], meta['frame_h'], meta['columns']
    frame = sheet.crop(((i % cols) * fw, (i // cols) * fh, (i % cols) * fw + fw, (i // cols) * fh + fh))
    bottom = frame.getchannel('A').point(lambda a: 255 if a > 128 else 0).getbbox()[3]
    return CELL - (meta['offset']['y'] + bottom)


def team_color(px, m, tint):
    """팀 색 레이어 픽셀(빨강 계열)을 tint 색으로. m(0~255)은 팀 색 레이어가 덮은 정도"""
    r, g, b, a = px
    if not m or not a:
        return px
    hi, lo = max(r, g, b), min(r, g, b)
    t = m / 255
    out = [round(c * (1 - t) + (lo + (hi - lo) * k / 255) * t) for c, k in zip((r, g, b), tint)]
    return (*out, a)


def portrait(sheet, meta, Image, team=None):
    """정면(idle_down) 첫 프레임의 윗부분을 정사각형으로 잘라 초상화로 쓴다. team 을 주면 같은 자리의 팀 색 표시도"""
    i = meta['animations']['idle_down']['frames'][0]
    fw, fh, cols = meta['frame_w'], meta['frame_h'], meta['columns']
    box = ((i % cols) * fw, (i // cols) * fh, (i % cols) * fw + fw, (i // cols) * fh + fh)
    frame = sheet.crop(box)
    bx0, by0, bx1, by1 = frame.getbbox()
    side = max(bx1 - bx0, 1)
    cx = (bx0 + bx1) // 2
    sq = (cx - side // 2, by0, cx - side // 2 + side, by0 + side)
    out = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    out.paste(frame.crop(sq), (0, 0))
    if team is None:
        return out
    m = Image.new('L', (side, side), 0)
    m.paste(team.crop(box).crop(sq), (0, 0))
    return out, m


def cut_dice(bnb_dir, Image):
    """DICE 이름 -> 주사위만 오린 그림(원본 픽셀 그대로, 둘레는 투명)"""
    base = os.path.join(bnb_dir, '2d', DICE_SRC)
    with open(base + '.json', encoding='utf-8') as f:
        atlas = json.load(f)
    sheet = Image.open(base + '.png').convert('RGBA')

    def frame(i):
        fr = atlas['frames'][i]
        return sheet.crop((fr['x'], fr['y'], fr['x'] + fr['w'], fr['y'] + fr['h']))

    def largest(im, keep):
        """keep(픽셀) 인 칸이 8방향으로 이어진 덩어리 가운데 가장 큰 것"""
        px = im.load()
        cells = {(x, y) for y in range(im.height) for x in range(im.width) if keep(px[x, y])}
        seen, best = set(), []
        for start in cells:
            if start in seen:
                continue
            seen.add(start)
            stack, comp = [start], []
            while stack:
                x, y = stack.pop()
                comp.append((x, y))
                for dx in (-1, 0, 1):
                    for dy in (-1, 0, 1):
                        n = (x + dx, y + dy)
                        if n in cells and n not in seen:
                            seen.add(n)
                            stack.append(n)
            if len(comp) > len(best):
                best = comp
        return set(best)

    def cut(im, body):
        """덩어리와 그 안쪽(빨강에 둘러싸인 흰 눈)을 오린다"""
        px = im.load()
        xs = [p[0] for p in body]
        ys = [p[1] for p in body]
        x0, y0, x1, y1 = min(xs), min(ys), max(xs), max(ys)
        outside, stack = set(), []
        for x in range(x0 - 1, x1 + 2):
            stack += [(x, y0 - 1), (x, y1 + 1)]
        for y in range(y0 - 1, y1 + 2):
            stack += [(x0 - 1, y), (x1 + 1, y)]
        while stack:
            p = stack.pop()
            if p in outside or p in body or not (x0 - 1 <= p[0] <= x1 + 1 and y0 - 1 <= p[1] <= y1 + 1):
                continue
            outside.add(p)
            stack += [(p[0] + 1, p[1]), (p[0] - 1, p[1]), (p[0], p[1] + 1), (p[0], p[1] - 1)]
        out = Image.new('RGBA', (x1 - x0 + 1, y1 - y0 + 1), (0, 0, 0, 0))
        po = out.load()
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                if (x, y) not in outside:
                    po[x - x0, y - y0] = px[x, y]
        return out

    def reddish(p):
        r, g, b, a = p
        return a >= 200 and r >= 120 and g <= r * 0.5 and b <= r * 0.65

    key = frame(DICE_KEY)
    body = largest(key, reddish)
    kp = key.load()
    reds = {kp[x, y][:3] for x, y in body}
    out = {}
    for name, i in DICE.items():
        im = frame(i)
        out[name] = cut(im, largest(im, lambda p: p[3] >= 200 and p[:3] in reds))
    w, h = out['die'].size
    if not (16 <= w <= 30 and 16 <= h <= 30) or any(abs(o.width - w) > 2 or abs(o.height - h) > 2 for o in out.values()):
        raise SystemExit(f'주사위를 오리지 못했다({DICE_SRC}): ' + ', '.join(f'{n} {o.size}' for n, o in out.items()))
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

    # 1-1) 캐릭터 합성: 그림 시트와 팀 색 표시(같은 칸 배치의 흑백 그림)
    # 1-2) 초상화: 원본(빨강)은 {id}.png, 다른 자리 색은 {id}_{자리}.png
    os.makedirs(os.path.join(out_dir, 'kit', 'portraits'), exist_ok=True)
    kit_out['team_tint'] = [list(t) if t else None for t in TEAM_TINT]
    kit_out['char_color'] = {cid: list(t) if t else None for cid, t in CHAR_COLOR.items()}
    for cid, code in BOMBERS.items():
        sheet, meta, team = compose_bomber(bnb_dir, code, Image)
        meta = {'file': f'characters/{cid}.png', 'team': f'characters/{cid}_team.png', **meta}
        meta['sole'] = sole_lift(sheet, meta)
        sheet.save(os.path.join(out_dir, 'kit', meta['file']), optimize=True)
        team.save(os.path.join(out_dir, 'kit', meta['team']), optimize=True)
        kit_out['characters'][cid] = meta
        face, face_team = portrait(sheet, meta, Image, team)
        face.save(os.path.join(out_dir, 'kit', 'portraits', f'{cid}.png'), optimize=True)

        def paint(tint):
            out = face.copy()
            if not tint:
                return out
            px, mk, po = face.load(), face_team.load(), out.load()
            for y in range(face.height):
                for x in range(face.width):
                    po[x, y] = team_color(px[x, y], mk[x, y], tint)
            return out
        for seat, tint in enumerate(TEAM_TINT):
            if tint:
                paint(tint).save(os.path.join(out_dir, 'kit', 'portraits', f'{cid}_{seat}.png'), optimize=True)
        paint(CHAR_COLOR.get(cid)).save(os.path.join(out_dir, 'kit', 'portraits', f'{cid}_own.png'), optimize=True)

    # 1-3) 아이콘(첫 프레임)
    os.makedirs(os.path.join(out_dir, 'kit', 'icons'), exist_ok=True)
    for name, src in ICONS.items():
        base = os.path.join(bnb_dir, '2d', src)
        with open(base + '.json', encoding='utf-8') as f:
            atlas = json.load(f)
        fr = next(fr for fr in atlas['frames'] if fr.get('w'))
        img = Image.open(base + '.png').convert('RGBA').crop((fr['x'], fr['y'], fr['x'] + fr['w'], fr['y'] + fr['h']))
        img.save(os.path.join(out_dir, 'kit', 'icons', f'{name}.png'), optimize=True)
        if name == 'tile_flag':
            for other, tint in FLAG_TINTS.items():
                recolor_red(img, tint).save(os.path.join(out_dir, 'kit', 'icons', f'{other}.png'), optimize=True)
        if name == 'gem_box':
            cut_gem(img, Image).save(os.path.join(out_dir, 'kit', 'icons', 'gem.png'), optimize=True)
    cut_spark(bnb_dir, Image).save(os.path.join(out_dir, 'kit', 'icons', 'spark.png'), optimize=True)
    # 1-4) 주사위(아이콘과 같은 폴더)
    for name, img in cut_dice(bnb_dir, Image).items():
        img.save(os.path.join(out_dir, 'kit', 'icons', f'{name}.png'), optimize=True)

    with open(os.path.join(out_dir, 'kit.json'), 'w', encoding='utf-8') as f:
        json.dump(kit_out, f, ensure_ascii=False, indent=1)

    # 2) 보드 지형
    n_map, map_size = build_map(bnb_dir, out_dir, Image)
    # 3) 전투 연출
    n_fx, fx_size = build_fx(bnb_dir, out_dir, Image)
    # 4) 꾸미기(캐릭터 장식·물풍선·이름표)
    n_deco = build_deco(bnb_dir, out_dir, Image)
    # 4-1) 이야기 판 몬스터
    n_mon, mon_size = build_mon(bnb_dir, out_dir, Image)
    # 5) 화면(UI) 조각: 버튼·판넬·창·아이콘·그림·글자
    ui = build_ui(bnb_dir, out_dir, Image)

    with open(os.path.join(out_dir, 'manifest.json'), 'w', encoding='utf-8') as f:
        json.dump({'source': 'NEXON REPLAY Boomhill Open Assets (Lab Track)',
                   'kit': KIT_FILES, 'bombers': BOMBERS, 'icons': [*ICONS, *FLAG_TINTS, 'gem', 'spark', *DICE],
                   'dice': {'src': DICE_SRC, 'frames': DICE},
                   'map': {name: src for name, (src, _) in MAP.items()},
                   'fx': {name: src for name, (src, *_) in FX.items()},
                   'monsters': {name: code for name, (code, _) in MONSTERS.items()},
                   'deco': {'wear': DECO_WEAR, 'bomb': DECO_BOMB, 'plate': DECO_PLATE, 'dice': DECO_DICE},
                   'ui': ui}, f, ensure_ascii=False, indent=1)
    print(f'ok: kit {sum(len(v) for v in KIT_FILES.values())} files, characters +{len(BOMBERS)}, icons {len(ICONS)}, dice {len(DICE)}, '
          f'map pieces {n_map} ({map_size[0]}x{map_size[1]}), fx {n_fx} ({fx_size[0]}x{fx_size[1]}), deco {n_deco}, '
          f'monsters {n_mon} ({mon_size[0]}x{mon_size[1]}), '
          f'ui {sum(len(v) for v in ui.values())}')


# ── 앱 아이콘·스플래시 ──────────────────────────────────────────────
# 잔디 위에서 만세하는 다오와 양옆 주사위 두 개(멈춘 주사위·구르는 주사위).
# 그림은 모두 붐힐 에셋이다: 캐릭터(다오), 잔디 타일, 주사위(DICE, build 결과의 kit/icons/die*.png).
# 안드로이드 적응형 아이콘은 108dp 판에 가운데 72dp 가 보이고, 런처에 따라 지름 66dp 원으로 잘린다.
ICON_DP = 16                  # 작업용 원본: 1dp = 16px (108dp = 1728px)
ICON_DENSITY = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
SPLASH_SIZES = {               # Capacitor 기본 splash.png 와 같은 크기(이 크기들이 모두 덮여야 기본 그림이 안 보임)
    'drawable': (480, 320),
    'drawable-land-mdpi': (480, 320), 'drawable-land-hdpi': (800, 480), 'drawable-land-xhdpi': (1280, 720),
    'drawable-land-xxhdpi': (1600, 960), 'drawable-land-xxxhdpi': (1920, 1280),
    'drawable-port-mdpi': (320, 480), 'drawable-port-hdpi': (480, 800), 'drawable-port-xhdpi': (720, 1280),
    'drawable-port-xxhdpi': (960, 1600), 'drawable-port-xxxhdpi': (1280, 1920),
}
SPLASH_BG = (0, 0, 0, 255)     # 웹 시작 화면(BI)과 같은 검정. android res values/splash.xml 과 맞춘다
ADAPTIVE_XML = """<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
</adaptive-icon>
"""


def icon_layers(art_dir, Image, ImageDraw, ImageFilter):
    """(배경, 앞 그림) 두 장. 둘 다 108dp 판(1728px)"""
    dp = ICON_DP
    size, c = 108 * dp, 54 * dp
    with open(os.path.join(art_dir, 'kit.json'), encoding='utf-8') as f:
        kit = json.load(f)
    with open(os.path.join(art_dir, 'map.json'), encoding='utf-8') as f:
        atlas = json.load(f)
    map_img = Image.open(os.path.join(art_dir, 'map.png')).convert('RGBA')

    def up(im, k):
        return im.resize((im.width * k, im.height * k), Image.NEAREST)

    def tile(name):
        fr = atlas['frames'][f'{name}:0']['frame']
        return map_img.crop((fr['x'], fr['y'], fr['x'] + fr['w'], fr['y'] + fr['h']))

    def character(cid, i):
        m = kit['characters'][cid]
        fw, fh, cols = m['frame_w'], m['frame_h'], m['columns']
        box = ((i % cols) * fw, (i // cols) * fh, (i % cols) * fw + fw, (i // cols) * fh + fh)
        frame = Image.open(os.path.join(art_dir, 'kit', m['file'])).convert('RGBA').crop(box)
        tint = kit['char_color'].get(cid)
        if tint:
            mask = Image.open(os.path.join(art_dir, 'kit', m['team'])).convert('L').crop(box)
            px, mk = frame.load(), mask.load()
            for y in range(frame.height):
                for x in range(frame.width):
                    px[x, y] = team_color(px[x, y], mk[x, y], tint)
        return frame.crop(frame.getbbox())

    def die(name):
        return Image.open(os.path.join(art_dir, 'kit', 'icons', f'{name}.png')).convert('RGBA')

    def centered(dst, im, cx, cy):
        dst.alpha_composite(im, (int(cx - im.width / 2), int(cy - im.height / 2)))

    # 배경: 잔디 체크, 가운데 밝은 빛, 가장자리 살짝 어둡게
    bg = Image.new('RGBA', (size, size), (0, 0, 0, 255))
    k = 8
    t = 40 * k
    grass = [up(tile('grass0'), k), up(tile('grass1'), k)]
    o = (size - t * 6) // 2 + t // 2
    for j in range(-1, 7):
        for i in range(-1, 7):
            bg.alpha_composite(grass[(i + j) % 2], (o + i * t, o + j * t))
    glow = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse((c - 40 * dp, c - 44 * dp, c + 40 * dp, c + 36 * dp), fill=(255, 250, 200, 120))
    bg.alpha_composite(glow.filter(ImageFilter.GaussianBlur(12 * dp)))
    edge = Image.new('RGBA', (size, size), (0, 30, 0, 90))
    ImageDraw.Draw(edge).ellipse((c - 52 * dp, c - 52 * dp, c + 52 * dp, c + 52 * dp), fill=(0, 0, 0, 0))
    bg.alpha_composite(edge.filter(ImageFilter.GaussianBlur(10 * dp)))

    # 앞 그림: 주사위 두 개, 그 앞에서 만세하는 다오(제 색 파랑)와 발밑 그림자
    fg = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    centered(fg, up(die('die_roll1'), 11), c - 22 * dp, c - 13 * dp)
    centered(fg, up(die('die'), 11), c + 22 * dp, c - 11 * dp)
    sw, sh = 26 * dp, 7 * dp
    shadow = Image.new('RGBA', (sw * 2, sh * 2), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).ellipse((sw // 2, sh // 2, sw * 3 // 2, sh * 3 // 2), fill=(10, 40, 10, 90))
    centered(fg, shadow.filter(ImageFilter.GaussianBlur(sh // 5)), c, c + 25 * dp)
    hero = up(character('dao', 40), 11)  # 40: 만세(hurrah) 마지막 프레임, 두 팔을 번쩍
    fg.alpha_composite(hero, (c - hero.width // 2, c + 26 * dp - hero.height))
    return bg, fg


def build_app_art(art_dir, res_dir, store_dir):
    from PIL import Image, ImageDraw, ImageFilter
    bg, fg = icon_layers(art_dir, Image, ImageDraw, ImageFilter)
    dp = ICON_DP
    full = bg.copy()
    full.alpha_composite(fg)
    inner = full.crop((18 * dp, 18 * dp, 90 * dp, 90 * dp))  # 실제로 보이는 가운데 72dp

    def masked(im, side, round_):
        out = im.resize((side, side), Image.LANCZOS)
        ss = 4
        m = Image.new('L', (side * ss, side * ss), 0)
        if round_:
            ImageDraw.Draw(m).ellipse((0, 0, side * ss - 1, side * ss - 1), fill=255)
        else:
            ImageDraw.Draw(m).rounded_rectangle((0, 0, side * ss - 1, side * ss - 1), side * ss * 0.18, fill=255)
        res = Image.new('RGBA', (side, side), (0, 0, 0, 0))
        res.paste(out, (0, 0), m.resize((side, side), Image.LANCZOS))
        return res

    # 예전에 만든 파일이 섞이지 않게 비우고 시작(생성물 폴더)
    shutil.rmtree(res_dir, ignore_errors=True)
    for name, scale in ICON_DENSITY.items():
        d = os.path.join(res_dir, f'mipmap-{name}')
        os.makedirs(d, exist_ok=True)
        layer = round(108 * scale)
        bg.convert('RGB').resize((layer, layer), Image.LANCZOS).save(os.path.join(d, 'ic_launcher_background.png'), optimize=True)
        fg.resize((layer, layer), Image.LANCZOS).save(os.path.join(d, 'ic_launcher_foreground.png'), optimize=True)
        legacy = round(48 * scale)  # 안드로이드 7 이하용(이 앱은 minSdk 26 이라 거의 안 쓰지만 기본 그림이 남지 않게)
        masked(inner, legacy, False).save(os.path.join(d, 'ic_launcher.png'), optimize=True)
        masked(inner, legacy, True).save(os.path.join(d, 'ic_launcher_round.png'), optimize=True)
    d = os.path.join(res_dir, 'mipmap-anydpi-v26')
    os.makedirs(d, exist_ok=True)
    for name in ('ic_launcher.xml', 'ic_launcher_round.xml'):
        with open(os.path.join(d, name), 'w', encoding='utf-8') as f:
            f.write(ADAPTIVE_XML)

    # 안드로이드 11 이하 시작 화면(splash.png): 검정 바탕 가운데 둥근 아이콘.
    # 안드로이드 12 이상은 시스템이 같은 검정 바탕에 앱 아이콘을 띄운다(values/splash.xml)
    for folder, (w, h) in SPLASH_SIZES.items():
        os.makedirs(os.path.join(res_dir, folder), exist_ok=True)
        im = Image.new('RGBA', (w, h), SPLASH_BG)
        side = round(min(w, h) * 0.3)
        im.alpha_composite(masked(inner, side, False), ((w - side) // 2, (h - side) // 2))
        im.convert('RGB').save(os.path.join(res_dir, folder, 'splash.png'), optimize=True)

    # Play 스토어 아이콘(512×512, 모서리는 Play 가 둥글게 자른다)
    os.makedirs(store_dir, exist_ok=True)
    inner.convert('RGB').resize((512, 512), Image.LANCZOS).save(os.path.join(store_dir, 'icon-512.png'), optimize=True)
    print(f'ok: app icons {len(ICON_DENSITY)} densities, splash {len(SPLASH_SIZES)}, store icon -> {res_dir}, {store_dir}')


if __name__ == '__main__':
    if len(sys.argv) >= 2 and sys.argv[1] == 'list-paths':
        list_paths()
    elif len(sys.argv) == 5 and sys.argv[1] == 'build':
        build(sys.argv[2], sys.argv[3], sys.argv[4])
    elif len(sys.argv) == 5 and sys.argv[1] == 'app-art':
        build_app_art(sys.argv[2], sys.argv[3], sys.argv[4])
    else:
        print(__doc__)
        sys.exit(2)
