# Draws the Slopless pig: even the pig won't touch slop.
# Run from the repo root: python3 brand/make.py   (needs Chrome and playwright)
import io
from PIL import Image
from playwright.sync_api import sync_playwright
K,G,PK,PD,W='#0b0b0b','#4ade80','#ff9fb5','#f0708d','#fff'
EAR=lambda f:f'<g{f}><path d="M38 21C30 10 17 7 9 12c-4 9 0 22 10 29 3-9 10-16 19-20z" fill="{PK}" stroke="{K}" stroke-width="4" stroke-linejoin="round"/><path d="M9 12c-4 9 0 22 10 29 2-6 5-10 9-14-3-8-11-14-19-15z" fill="{PD}" stroke="{K}" stroke-width="4" stroke-linejoin="round"/></g>'
def pig(look=5,shut=0,brow=0,sn=0,cls=False):
    c=lambda n:f' class="{n}"' if cls else ''
    s=EAR('')+EAR(' transform="matrix(-1 0 0 1 100 0)"')+f'<path d="M50 17c25 0 40 17 40 38 0 23-16 38-40 38S10 78 10 55c0-21 15-38 40-38z" fill="{PK}" stroke="{K}" stroke-width="4"/>'
    for i,x in enumerate((33,67)):
        s+=f'<circle cx="{x}" cy="46" r="10.5" fill="{W}" stroke="{K}" stroke-width="3.5"/><circle{c("e")} cx="{x+look}" cy="49.5" r="4.6" fill="{K}"/>'
        s+=f'<path{c("lid")} d="M{x-12.2} {47+brow}a12.2 12.2 0 0 1 24.4 0z" fill="{PD}" stroke="{K}" stroke-width="3.5" stroke-linejoin="round"/>'
        if shut or cls: s+=f'<g{c("shut")}><circle cx="{x}" cy="46" r="10.5" fill="{PD}" stroke="{K}" stroke-width="3.5"/><path d="M{x-10} 49q10 7 20 0" fill="none" stroke="{K}" stroke-width="3.5"/></g>'
    s+=f'<g{c("sn")} transform="translate(0 {sn})"><ellipse cx="50" cy="65" rx="18" ry="12" fill="{PD}" stroke="{K}" stroke-width="4"/><ellipse cx="43.5" cy="65" rx="3" ry="4.8" fill="{K}"/><ellipse cx="56.5" cy="65" rx="3" ry="4.8" fill="{K}"/></g>'
    return s+f'<path d="M42 84q8-5 17-1" fill="none" stroke="{K}" stroke-width="4" stroke-linecap="round"/>'
DISC=f'<circle cx="50" cy="50" r="50" fill="{G}"/>'
fit=lambda p,k=.76,y=1:f'<g transform="translate(50 {50+y}) scale({k}) translate(-50 -50)">{p}</g>'
def svg(inner,size='',box='0 0 100 100'): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box}"{size}>{inner}</svg>'
if __name__=='__main__':
    # looks one way, then the other, blinks slowly, sniffs, goes back to judging you
    F=[(dict(),1400)]+[(dict(look=l),45) for l in(3,0,-3)]+[(dict(look=-5),800)]+[(dict(look=-5,sn=n),70) for n in(-2.5,0,-2.5,0)]+[(dict(look=-5),350),(dict(shut=1),420)]+[(dict(look=5,brow=-3),240),(dict(),900)]
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path='/usr/bin/google-chrome'); g=b.new_page()
        def shot(size,inner,bg,clear=False,box='0 0 100 100'):
            g.set_viewport_size({'width':size,'height':size}); g.set_content(f'<body style="margin:0;background:{bg}">'+svg(inner,f' width="{size}" height="{size}" style="display:block"',box)); return Image.open(io.BytesIO(g.screenshot(omit_background=clear)))
        shot(1000,fit(pig(),.7),G).convert('RGB').save('brand/slopless.png'); shot(1000,pig(),'transparent',True,'0 3 100 95').save('brand/slopless-clear.png')
        shot(180,fit(pig(),.76),G).convert('RGB').save('public/icon.png')
        im=[shot(500,fit(pig(**k),.7),G).convert('RGB').quantize(48,dither=0) for k,_ in F]
        im[0].save('brand/slopless.gif',save_all=True,append_images=im[1:],duration=[t for _,t in F],loop=0,optimize=False)
    open('public/favicon.svg','w').write(svg(DISC+fit(pig(),.84))+'\n')
    css='.e{animation:e 7s infinite}.shut{opacity:0;animation:s 7s infinite step-end}@keyframes e{0%,55%{transform:none}58%,78%{transform:translateX(-10px)}81%,100%{transform:none}}@keyframes s{0%,77.9%{opacity:0}78%{opacity:1}81.5%{opacity:0}}@media(prefers-reduced-motion:reduce){.e,.shut{animation:none}}'
    open('public/logo.svg','w').write(svg(f'<style>{css}</style>'+DISC+fit(pig(cls=True),.8))+'\n')
