# Draws the Slopless mark: a bin that can barely keep the slop in.
# Run from the repo root: python3 brand/make.py   (needs Chrome and playwright)
import io
from PIL import Image
from playwright.sync_api import sync_playwright
W,G,BG='#f4f4f2','#4ade80','#000'
CAN=f'<path fill="{W}" d="M15.8 35h68.4l-6.7 56.500a6 6 0 0 1-6 5.500h-43a6 6 0 0 1-6-5.500z"/>'.replace('500','5')
LID=f'<path fill="{W}" fill-rule="evenodd" d="M7 12h28V6.5A5.500 5.500 0 0 1 40.500 1h19A5.500 5.500 0 0 1 65 6.500V12h28v12.500H7zM43 8.500V12h14V8.500z"/>'.replace('500','5')
def slop(d=0): # d: how much further the long drip has run
    return f'<path fill="{G}" d="M12 30h76v17a7 7 0 0 1-14 0v-2.500a4 4 0 0 0-8 0v{26+d:.2f}a8 8 0 0 1-16 0V52a4 4 0 0 0-8 0v6a7.500 7.500 0 0 1-15 0v-9.500a3.500 3.500 0 0 0-7 0 4 4 0 0 1-8 0z"/>'.replace('500 ','5 ').replace('.500','.5')
def mark(a=12.5,d=0,y=0): # a: how far the lid is tipped open
    return f'<g transform="translate(0 {y})">{CAN}{slop(d)}<g transform="translate(0 {(1-a/12.5)*4:.2f}) rotate({-a} 88 26)">{LID}</g></g>'
fit=lambda p,k=.62:f'<g transform="translate(50 50) scale({k}) translate(-50 -50)">{p}</g>'
def svg(inner,size='',box='0 0 100 100'): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box}"{size}>{inner}</svg>'
if __name__=='__main__':
    # sits there dripping, the lid rattles, slams shut, then the slop shoves it open again
    F=[(mark(d=d),90) for d in(0,.6,1.4,2.4,3.6,5,6,6.6,7)]+[(mark(d=7),500)]
    F+=[(mark(a,7,y),50) for a,y in((9,0),(14,-1),(8,0),(14,-1),(6,0))]+[(mark(0,7,2),60),(mark(0,6,0),900)]
    F+=[(mark(a,6,y),55) for a,y in((3,0),(0,1),(4,0),(0,1))]+[(mark(a,d,y),50) for a,d,y in((8,5,-2),(14,3,-3),(15,1.5,-1),(14,.5,0),(11,0,0),(12.5,0,0))]+[(mark(),900)]
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path='/usr/bin/google-chrome'); g=b.new_page()
        def shot(size,inner,bg,clear=False):
            g.set_viewport_size({'width':size,'height':size}); g.set_content(f'<body style="margin:0;background:{bg}">'+svg(inner,f' width="{size}" height="{size}" style="display:block"')); return Image.open(io.BytesIO(g.screenshot(omit_background=clear)))
        shot(1000,fit(mark()),BG).convert('RGB').save('brand/slopless.png'); shot(1000,mark(),'transparent',True).save('brand/slopless-clear.png')
        shot(180,fit(mark(),.7),BG).convert('RGB').save('public/icon.png')
        im=[shot(500,fit(m),BG).convert('RGB').quantize(24,dither=0) for m,_ in F]
        im[0].save('brand/slopless.gif',save_all=True,append_images=im[1:],duration=[t for _,t in F],loop=0,optimize=False)
    open('public/favicon.svg','w').write(svg('<rect width="100" height="100" rx="22"/>'+fit(mark(),.78))+'\n')
    css='.l{transform-origin:88px 26px;animation:l 6s infinite}@keyframes l{0%,60%{transform:none}62%{transform:rotate(4deg)}64%{transform:rotate(-2deg)}66%{transform:rotate(5deg)}68%{transform:rotate(-2deg)}71%,83%{transform:translateY(4px) rotate(12.5deg)}86%{transform:rotate(-2.5deg)}89%{transform:rotate(1.5deg)}91%,100%{transform:none}}@media(prefers-reduced-motion:reduce){.l{animation:none}}'
    open('public/logo.svg','w').write(svg(f'<style>{css}</style>{CAN}{slop()}<g class="l"><g transform="rotate(-12.5 88 26)">{LID}</g></g>')+'\n')
