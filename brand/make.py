# Draws the PumpScreener mark: a pixel P with a green candle that pumps into its bowl.
# Run from the repo root: python3 brand/make.py
from PIL import Image, ImageDraw
P=["11111.","111111","11..11","11..11","111111","11111.","11....","11...."]
CELLS={(c,r) for r,row in enumerate(P) for c,v in enumerate(row) if v=='1'}
WHITE,GREEN,HOT,BG,OFF=(244,244,242),(74,222,128),(200,255,220),(0,0,0),(15,15,15)
N=12                      # LED grid; the 6x8 letter sits at (3,2)
def frame(size,core=2,flash=-1,trail=0,squash=False,leds=True):
    u=size//(N); off=(size-u*N)//2; g=max(1,u//12) if leds else 0
    im=Image.new('RGB',(size,size),BG); d=ImageDraw.Draw(im)
    def px(c,r,col): 
        x,y=off+(c+3)*u,off+(r+2)*u; d.rectangle((x+g,y+g,x+u-1-g,y+u-1-g),fill=col)
    if leds:
        for r in range(-2,10):
            for c in range(-3,9): px(c,r,OFF)
    for c,r in CELLS:
        ring=max(abs(c-2.5),abs(r-2.5))-.5
        px(c,r,HOT if ring==flash else GREEN if flash-1<=ring<flash and flash>0 else WHITE)
    if core is not None:
        for i in range(trail,0,-1):
            a=.55/i
            for c in(2,3):
                r=core+1+i
                if r<10: px(c,r,tuple(int(v*a) for v in GREEN) if (c,r) not in CELLS else tuple(int(w*(1-a)+v*a) for w,v in zip(WHITE,GREEN)))
        for r in ((core+1,) if squash else (core,core+1)):
            for c in(2,3):
                if r<10: px(c,r,HOT if flash==1 else GREEN)
    return im
def seq(size,**k):
    F=[(frame(size,**k),1500)]
    F+=[(frame(size,core=2,squash=True,**k),90)]
    F+=[(frame(size,core=c,**k),55) for c in(4,6,8)]+[(frame(size,core=None,**k),240)]
    F+=[(frame(size,core=8,**k),130),(frame(size,core=8,squash=True,**k),170)]
    F+=[(frame(size,core=c,trail=t,**k),50) for c,t in((7,1),(6,2),(5,3),(4,3),(3,3),(1,3))]
    F+=[(frame(size,core=2,trail=2,flash=1,**k),60),(frame(size,flash=2,**k),70),(frame(size,flash=3,**k),70),(frame(size,flash=4,**k),70),(frame(size,flash=5,**k),70)]
    return F
if __name__=='__main__':
    F=seq(480); pal=Image.new('P',(1,1))
    F[0][0].save('brand/pumpscreener.gif',save_all=True,append_images=[f for f,_ in F[1:]],duration=[t for _,t in F],loop=0,optimize=False,disposal=1)
    frame(960).save('brand/pumpscreener.png'); frame(180,leds=False).save('public/icon.png')
    path='M0 0h5v1h1v4h-1v1h-3v2h-2zM2 2v2h2v-2z'
    still=f'<path fill="#f4f4f2" fill-rule="evenodd" d="{path}"/><path fill="#4ade80" d="M2 2h2v2h-2z"/>'
    open('public/favicon.svg','w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-3 -2 12 12"><path d="M-3-2h12v12H-3z"/>{still}</svg>\n')
    css='''.p{animation:p 5s infinite step-end}.c{animation:c 5s infinite step-end}
@keyframes c{0%{transform:none}62%{transform:translateY(2px)}63%{transform:translateY(4px)}64%{transform:translateY(6px);opacity:1}65%{opacity:0;transform:translateY(6px)}72%{opacity:1;transform:translateY(5px)}76%{transform:translateY(4px)}77%{transform:translateY(3px)}78%{transform:translateY(2px)}79%{transform:translateY(1px)}80%{transform:translateY(-1px)}82%{transform:none}}
@keyframes p{0%{fill:#f4f4f2}81%{fill:#c8ffdc}83%{fill:#4ade80}86%{fill:#f4f4f2}}
@media(prefers-reduced-motion:reduce){.p,.c{animation:none}}'''
    open('public/logo.svg','w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 6 8" shape-rendering="crispEdges"><style>{css}</style>{still.replace("<path fill=",chr(60)+"path class=\"p\" fill=",1).replace("<path fill=\"#4ade80\"","<path class=\"c\" fill=\"#4ade80\"")}</svg>\n')
    w=[0,1,3,6,8,10,12,14,15,17]; s=Image.new('RGB',(240*5,480))
    for i,k in enumerate(w): s.paste(F[k][0].resize((240,240)),(i%5*240,i//5*240))
    s.save('shots/strip.png')
