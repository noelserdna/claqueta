# uso: claqueta-parchear.py original.mp4 salida.mp4 parche.<a>-<b>.mkv ...
# Pega los parches (vídeo) en el original sin recodificar: corta el vídeo original en sus keyframes a-b+1,
# sustituye los trozos y conserva el audio original entero.
import sys,subprocess,re,os,tempfile,json
orig,sal=sys.argv[1],sys.argv[2]; parches=sorted(((int(re.search(r'\.(\d+)-(\d+)\.mkv$',f).group(1)),int(re.search(r'\.(\d+)-(\d+)\.mkv$',f).group(2)),f) for f in sys.argv[3:]))
def run(*a): r=subprocess.run(a,capture_output=True,text=True); assert r.returncode==0, r.stderr[-1500:]; return r.stdout
def nfr(f): return int(run('ffprobe','-v','error','-select_streams','v','-count_packets','-show_entries','stream=nb_read_packets','-of','csv=p=0',f).split()[0])
kf={round(float(x)*30) for x in run('ffprobe','-v','error','-select_streams','v','-skip_frame','nokey','-show_entries','frame=pts_time','-of','csv=p=0',orig).split()}
total=nfr(orig); cortes=set()
for a,b,f in parches:
  assert a in kf, f'{a} no es keyframe'; assert b+1 in kf or b+1==total, f'{b+1} no es keyframe'
  n=nfr(f); assert n==b-a+1, f'{f}: {n} fotogramas, se esperaban {b-a+1}'
  cortes|={a,b+1}
cortes=sorted(c for c in cortes if 0<c<total)
T=tempfile.mkdtemp(dir=os.path.dirname(os.path.abspath(sal)))
run('ffmpeg','-v','error','-i',orig,'-map','0:v','-c','copy','-f','segment','-segment_frames',','.join(map(str,cortes)),'-reset_timestamps','1',f'{T}/o%04d.mkv')
bordes=[0]+cortes; fin=cortes+[total]; lista=[]
porinicio={a:(b,f) for a,b,f in parches}
for i,ini in enumerate(bordes):
  if ini in porinicio: lista.append((os.path.abspath(porinicio[ini][1]),fin[i]-ini))
  elif not any(a<=ini<=b for a,b,_ in parches): lista.append((f'{T}/o{i:04d}.mkv',fin[i]-ini))
# «duration» por trozo (n/30 exacto): sin él, el concat deja un hueco de 2 fotogramas en cada unión (retardo de los B).
open(f'{T}/l.txt','w').write(''.join(f"file '{x}'\nduration {n/30!r}\n" for x,n in lista))
run('ffmpeg','-v','error','-y','-f','concat','-safe','0','-i',f'{T}/l.txt','-map','0:v','-c','copy',f'{T}/v.mkv')
run('ffmpeg','-v','error','-y','-i',f'{T}/v.mkv','-i',orig,'-map','0:v','-map','1:a','-c','copy','-movflags','+faststart',sal)
n=nfr(sal); assert n==total, f'salida con {n} fotogramas, el original {total}'
pts=lambda f: sorted(float(x) for x in run('ffprobe','-v','error','-select_streams','v','-show_entries','packet=pts_time','-of','csv=p=0',f).split())
po,ps=pts(orig),pts(sal); dmax=max(abs(x-y) for x,y in zip(po,ps)); assert dmax<0.002, f'desfase de tiempos {dmax:.3f}s'
d=lambda f: float(run('ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',f))
print(f'ok: {len(parches)} parches · {n} fotogramas · desfase máx {dmax*1000:.1f} ms · {d(orig):.3f}s → {d(sal):.3f}s')
subprocess.run(['rm','-rf',T])
