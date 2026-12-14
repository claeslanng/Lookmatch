# Builds graded reference images for the Classics looks from the app's own sample photos.
import numpy as np
from PIL import Image
import os, sys
S=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'samples') + '/'
OUT=sys.argv[1] if len(sys.argv) > 1 else '/tmp/classics'
os.makedirs(OUT, exist_ok=True)
def load(n,h=900):
    im=Image.open(S+n).convert('RGB'); w=int(im.width*h/im.height); return np.asarray(im.resize((w,h),Image.LANCZOS)).astype(np.float32)/255
base=np.concatenate([load('photo-day.jpg'),load('photo-portrait.jpg'),load('photo-city.jpg')],axis=1)
def lum(x): return (x*[0.2126,0.7152,0.0722]).sum(-1,keepdims=True)
def s(x,k):  # S-curve contrast
    f=lambda v:1/(1+np.exp(-k*(v-0.5))); return (f(x)-f(0))/(f(1)-f(0))
def sat(x,a): l=lum(x); return np.clip(l+(x-l)*a,0,1)
def split(x,sh,hi,amt=1.0):  # tint shadows / highlights
    l=lum(x); ws=np.clip(1-l*1.6,0,1)**1.5; wh=np.clip((l-0.45)*1.8,0,1)**1.2
    return np.clip(x+amt*(ws*np.array(sh)+wh*np.array(hi)),0,1)
def lift(x,b,w=1.0): return b+(w-b)*x
def curves(x,r,g,b): # per-channel gamma
    return np.stack([x[...,0]**r,x[...,1]**g,x[...,2]**b],-1)
G={}
def ot(x):
    x=s(x,6)
    r,g,b=x[...,0],x[...,1],x[...,2]
    cool=np.clip((b-r)*3,0,1)[...,None]  # blues and cyans swing to teal
    x=x*(1-cool)+cool*np.stack([r*0.75,(g+b)/2*1.02,b*0.95],-1)
    return sat(split(x,[-0.16,0.04,0.13],[0.13,0.04,-0.10]),1.2)
G['orange-teal']=ot
G['bleach-bypass']=lambda x: s(sat(x,0.3),9.5)*0.96
G['cross-process']=lambda x: sat(curves(s(x,6),0.85,0.9,1.25)*[1.0,1.03,0.9]+[0,0,0.07]*(1-lum(x)),1.3).clip(0,1)
G['matte-film']=lambda x: lift(sat(split(s(x,3.5),[0.03,0.01,-0.02],[0.05,0.03,-0.04]),0.8),0.14,0.92)
G['muted-cinematic']=lambda x: lift(sat(split(s(x,6.5),[-0.08,0.02,0.07],[0.07,0.03,-0.03]),0.5),0.06,0.96)
G['golden-film']=lambda x: lift(sat(split(curves(s(x,4.5),0.88,0.96,1.18),[0.06,0.03,-0.05],[0.13,0.07,-0.09]),1.0),0.05,0.98)
def em(x):
    x=s(x,5); r,g,b=x[...,0],x[...,1],x[...,2]
    green=np.clip((g-np.maximum(r,b))*4,0,1)[...,None]  # greens swing to emerald / teal
    x=x*(1-green)+green*np.stack([r*0.8,g*0.95,np.minimum(1,b*1.25+0.05)],-1)
    return lift(sat(split(x,[-0.04,0.05,0.06],[0.03,-0.01,0.02]),1.0),0.05,0.97)
G['emerald-film']=em
for k,f in G.items():
    out=(np.clip(f(base.copy()),0,1)*255+0.5).astype(np.uint8)
    Image.fromarray(out).save(f'{OUT}/{k}.png')
    print(k)
