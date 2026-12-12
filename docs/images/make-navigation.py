from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).parent
FONT = Path('C:/Windows/Fonts/segoeui.ttf')
BOLD = Path('C:/Windows/Fonts/segoeuib.ttf')

def font(size, bold=False):
    return ImageFont.truetype(str(BOLD if bold else FONT), size)

def draw_menu(name, title, items, caption):
    width, height = 1300, 230
    image = Image.new('RGB', (width, height), '#f7f8fb')
    d = ImageDraw.Draw(image)
    d.rounded_rectangle((16, 16, width - 16, height - 16), radius=18, fill='white', outline='#d9deea', width=2)
    d.rounded_rectangle((32, 32, 245, 150), radius=14, fill='#421091')
    d.text((48, 51), 'Human Service', font=font(21, True), fill='white')
    d.text((48, 83), 'Forum', font=font(31, True), fill='white')
    d.text((275, 36), title, font=font(25, True), fill='#24243a')
    x = 275
    y = 82
    for item in items:
        tw = d.textbbox((0, 0), item, font=font(21))[2]
        d.rounded_rectangle((x, y, x + tw + 28, y + 43), radius=10, fill='#efeafa')
        d.text((x + 14, y + 9), item, font=font(21), fill='#421091')
        x += tw + 42
    d.text((35, 172), caption, font=font(18), fill='#596579')
    image.save(ROOT / name, optimize=True)

draw_menu('volunteer-navigation.png', 'Volunteer top menu', ['Browse Projects', 'My Projects', 'My Profile', 'Messages', 'Help'], 'Illustration of where to start. The live menu may wrap on a smaller screen.')
draw_menu('organization-navigation.png', 'Organization top menu', ['My Projects', 'Applicants', 'Settings', 'Messages', 'Help'], 'Illustration of where to start. The live menu may wrap on a smaller screen.')

image = Image.new('RGB', (1300, 330), 'white')
d = ImageDraw.Draw(image)
nodes = [
    (20, 120, 230, 200, 'People'),
    (315, 120, 535, 200, 'Website'),
    (655, 28, 940, 95, 'Supabase: accounts and data'),
    (655, 132, 940, 200, 'FastAPI: project endpoints'),
    (655, 237, 940, 305, 'Gemini: optional AI help'),
]
for x1, y1, x2, y2, label in nodes:
    d.rounded_rectangle((x1, y1, x2, y2), radius=15, fill='#efeafa', outline='#a991d0', width=2)
    box = d.textbbox((0, 0), label, font=font(20, True))
    d.text((x1 + (x2-x1-(box[2]-box[0]))/2, y1 + (y2-y1-24)/2), label, font=font(20, True), fill='#421091')
for start, end in [((230,160),(315,160)),((535,160),(655,60)),((535,160),(655,165)),((535,160),(655,270))]:
    d.line((start,end), fill='#596579', width=3)
    ex, ey = end
    d.polygon([(ex,ey),(ex-13,ey-6),(ex-13,ey+6)], fill='#596579')
d.text((1010, 115), 'Email is sent by separate', font=font(19), fill='#596579')
d.text((1010, 143), 'functions if configured.', font=font(19), fill='#596579')
image.save(ROOT / 'system-overview.png', optimize=True)
