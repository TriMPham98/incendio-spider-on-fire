"""Run from repo root with Blender 5 in background mode. Build the editable suit and runtime GLB."""
import bpy, re, math
from math import pi, sin, cos, sqrt
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
from pathlib import Path

root = Path(__file__).resolve().parents[2]
models = root / 'public/models'
assets = root / 'production/models'
assets.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(models / 'peter.glb'))
scene = bpy.context.scene
bpy.context.view_layer.update()
src = next(o for o in scene.objects if o.type == 'ARMATURE')
deps = bpy.context.evaluated_depsgraph_get()
def clean(n): return re.sub(r'_\d+$','',n)
# Rebind the shared body and gloves in the displayed T pose, in metres.
rest = {}
for b in src.pose.bones:
    n = clean(b.name)
    if n.startswith('_') or 'End' in n or n.endswith('4'): continue
    m = src.matrix_world @ b.matrix
    rest[n] = (m.translation.copy(), m.to_quaternion(), clean(b.parent.name))
parts = {}
for o in scene.objects:
    if o.type != 'MESH' or not o.material_slots: continue
    name = o.material_slots[0].name.split('.')[0]
    if name not in ('TORSO','ARMS','LEGS','HANDS'): continue
    geo = o.evaluated_get(deps).data
    xyz = [o.matrix_world @ v.co for v in geo.vertices]
    weights = [{clean(o.vertex_groups[g.group].name): g.weight for g in v.groups} for v in geo.vertices]
    parts[name] = xyz, [list(f.vertices) for f in geo.polygons], weights
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 60
def link(name,data):
    obj = bpy.data.objects.new(name,data)
    scene.collection.objects.link(obj)
    return obj

def finish(name,color,metal=0,rough=.48,glow=0):
    m=bpy.data.materials.new(name)
    m.diffuse_color=(*color,1)
    m.use_nodes=True
    inputs=m.node_tree.nodes.get('Principled BSDF').inputs
    inputs['Base Color'].default_value=m.diffuse_color
    inputs['Metallic'].default_value=metal
    inputs['Roughness'].default_value=rough
    if glow:
        inputs['Emission Color'].default_value=m.diffuse_color
        inputs['Emission Strength'].default_value=glow
    return m

suit=finish('Ballistic knit',(.013,.009,.026),.06,.64)
mask=finish('Amethyst',(.094,.022,.173),.12)
silk=finish('Midnight mantle',(.014,.008,.027),.1,.58)
silk.use_backface_culling=False
plate=finish('Anodized violet',(.068,.026,.126),.38,.36)
scarf=finish('Wool scarf',(.013,.01,.02),.02,.82)
stiff=finish('Stiffened collar',(.016,.011,.026),.12,.46)
leather=finish('Boot leather',(.012,.01,.016),.12,.3)
claw=finish('Talons',(.105,.085,.145),.82,.18)
stud=finish('Titanium studs',(.18,.16,.21),.9,.3)
black=finish('Carbon',(.009,.006,.014),.14)
metal=finish('Gunmetal',(.047,.041,.062),.64,.36)
rim=finish('Brushed edges',(.136,.122,.158),.72,.34)
light=finish('Plasma',(.35,.006,.92),.15,.3,1.65)
lens=finish('Lenses',(.72,.45,1),0,.23,3)
mark=finish('Crest',(.095,.028,.164),.22)

# Tiled halftone pigment on the crest and collar, packed for both GLB and Blender.
dots = bpy.data.images.new('Screen print', width=64, height=64, alpha=False)
pixels = []
for y in range(64):
    for x in range(64):
        dx = (x + 0.5) % 16 - 8
        dy = (y + 0.5) % 16 - 8
        ink = .77 + .23 * min(1, max(0, math.hypot(dx,dy) - 3))
        pixels.extend([ink,ink,ink,1])
nodes=mark.node_tree.nodes
texture=nodes.new('ShaderNodeTexImage')
texture.image=dots
texture.location=(-600,280)
# Use the image directly so glTF keeps the base colour texture.
colour=mark.diffuse_color
dots.pixels[:] = [v*colour[i%4]**(1/2.2) for i,v in enumerate(pixels)]
dots.pack()
mark.node_tree.links.new(texture.outputs[0],nodes.get('Principled BSDF').inputs['Base Color'])

# The scalloped hem follows seven independently driven strips.
def drape(u,v):
    x=(u*2-1)*(.162+.308*v)
    y=.103+.109*(1-(1-v)**5)+.019*cos(12*pi*u)*(.2+.8*v)+.062*(1-(2*u-1)**2)
    z=1.512-1.203*v+.15*(1-abs((u*3%1)*2-1))*v**8
    return (x,y,z)

rig=link('Prowler',bpy.data.armatures.new('Prowler skeleton'))
rig.show_in_front=True
rig.data.display_type='OCTAHEDRAL'
bpy.context.view_layer.objects.active=rig
rig.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
bones=rig.data.edit_bones
for name,(head,q,parent) in rest.items():
    b=bones.new(name)
    b.head=head
    children=[p for p,r,n in rest.values() if n==name]
    size=min(.5,(children[0]-head).length) if children else (.19 if name=='Head' else .03)
    b.tail=head+q@Vector((0,size,0))
    b.align_roll(q@Vector((0,0,1)))
    if parent in bones: b.parent=bones[parent]
for c in range(7):
    parent=bones['Spine2']
    for j in range(5):
        b=bones.new(f'Mantle{c}Seg{j}')
        b.head=drape(c/6,j/5)
        b.tail=drape(c/6,(j+1)/5)
        b.parent=parent
        parent=b
bpy.ops.object.mode_set(mode='OBJECT')
scene.tool_settings.use_keyframe_insert_auto=False

# Accumulate primitives by finish and assembly to keep runtime draws bounded.
groups={}
def add(group,mat,verts,faces,weights,smooth=True):
    vs,fs,ws,ms,sm=groups.setdefault(group,([],[],[],[],[]))
    start=len(vs)
    vs.extend(verts)
    fs.extend([[start+i for i in f] for f in faces])
    ws.extend([{weights:1}]*len(verts) if isinstance(weights,str) else weights)
    ms.extend([mat]*len(faces))
    sm.extend([smooth]*len(faces))

for name,(verts,faces,weights) in parts.items():
    add('Body' if name!='HANDS' else 'Gloves',suit if name!='HANDS' else black,verts,faces,weights)
torso=BVHTree.FromPolygons(*parts['TORSO'][:2])
def chest(x,z):
    p,_,idx,_=torso.ray_cast((x,-.4,z),(0,1,0))
    return p,idx

def surface(group,mat,bone,rows,closed=True,caps=True,smooth=True):
    n=len(rows[0])
    faces=[]
    for j in range(len(rows)-1):
        for k in range(n if closed else n-1):
            a=j*n+k
            b=j*n+(k+1)%n
            faces.append([a,b,b+n,a+n])
    if caps:
        faces.extend([list(reversed(range(n))),list(range((len(rows)-1)*n,len(rows)*n))])
    add(group,mat,[v for row in rows for v in row],faces,bone,smooth)

def loft(group,m,bone,profile,x=0,n=36,power=1,axis='z',smooth=True):
    # Each section is height, lateral radius, depth radius, depth centre.
    def curve(a): return math.copysign(abs(a)**power,a)
    rows=[]
    for z,w,d,y in profile:
        row=[]
        for i in range(n):
            a=2*pi*i/n
            u=w*curve(cos(a)); v=d*curve(sin(a))
            row.append((x+u,y+v,z) if axis=='z' else (z,y+u,x+v))
        rows.append(row)
    surface(group,m,bone,rows,smooth=smooth)

def drum(group,m,bone,c,r,h,axis='z',n=20):
    x,y,z=c
    if axis=='x': x,z=z,x
    loft(group,m,bone,[(z+h*a,r*f,r*f,y) for a,f in [(-.5,.88),(-.39,1),(.39,1),(.5,.88)]],x,n,axis=axis)

def box(group,m,bone,c,size):
    x,y,z=c
    a,b,d=[v/2 for v in size]
    loft(group,m,bone,[(z+d*t,a*f,b*f,y) for t,f in [(-1,.91),(-.84,1),(.84,1),(1,.91)]],x,12,.24,smooth=False)

def shield(group,m,bone,x,profile):
    # Horizontal sections run from the tip up. Fold each face along a raised spine.
    rows=[]
    for z,w,y,rise in profile:
        rows.append([(x+w*u,y-rise*v,z) for u,v in
                     [(-1,0),(-.82,.46),(0,1),(.82,.46),(1,0),(.85,-.45),(-.85,-.45)]])
    surface(group,m,bone,rows,smooth=False)

# Wrap a graphic around a curved surface. Subdivide the triangles before projection.
from mathutils.geometry import tessellate_polygon
def applique(group,m,bone,outline,project,depth=3,reverse=False):
    poly=[Vector((x,z,0)) for x,z in outline]
    vs=[];fs=[];ws=[];seen={}
    def point(p):
        key=tuple(round(k,6) for k in p)
        if key not in seen:
            seen[key]=len(vs)
            co,wt=project(p.x,p.y)
            vs.append(co);ws.append(wt if wt else {bone:1})
        return seen[key]
    def split(a,b,c,n):
        if not n:
            f=[point(a),point(b),point(c)]
            if ((b-a).cross(c-a).z<0) != reverse:f.reverse()
            fs.append(f);return
        d,e,f=(a+b)/2,(b+c)/2,(c+a)/2
        for tri in [(a,d,f),(d,b,e),(f,e,c),(d,e,f)]:split(*tri,n-1)
    for tri in tessellate_polygon([poly]):split(*(poly[i] for i in tri),depth)
    add(group,m,vs,fs,ws)

# Tapered jaw, temples and domed crown.
head=[(1.566,.031,.038,-.028),(1.589,.049,.061,-.025),(1.624,.061,.079,-.012),(1.666,.074,.094,-.002),(1.71,.079,.098,.002),(1.745,.076,.093,.005),(1.772,.067,.081,.006),(1.795,.051,.065,.007),(1.81,.031,.042,.008),(1.816,.015,.022,.008),(1.818,.002,.003,.008)]
loft('Cowl',mask,'Head',head,n=64)
def face(x,z,pad):
    for a,b in zip(head,head[1:]):
        if a[0]<=z<=b[0]:
            t=(z-a[0])/(b[0]-a[0])
            r,d,y=[v+(w-v)*t for v,w in zip(a[1:],b[1:])]
            if abs(x)>.05:
                angle=math.asin(.05/r)+(abs(x)-.05)*32
                return (math.copysign((r+pad)*sin(angle),x),y-(d+pad)*cos(angle),z),None
            return (x,y-d*sqrt(max(.005,1-(x/r)**2))-pad,z),None
for s in (-1,1):
    # Recessed visor, sloped brow, cheek armour and gill vents.
    def shell(m,pad,outline):
        applique('Cowl',m,'Head',[(s*x,z) for x,z in outline],lambda x,z:face(x,z,pad))
    shell(black,.003,[(0,1.625),(0,1.716),(.037,1.753),(.069,1.739),(.086,1.709),(.077,1.654),(.036,1.642)])
    shell(plate,.005,[(0,1.707),(0,1.723),(.042,1.767),(.062,1.75),(.041,1.747)])
    shell(metal,.007,[(.002,1.702),(.045,1.746),(.079,1.739),(.054,1.723),(.012,1.689)])
    shell(light,.006,[(.009,1.686),(.057,1.72),(.042,1.695),(.019,1.684)])
    shell(lens,.008,[(.013,1.687),(.052,1.715),(.04,1.697),(.02,1.687)])
    shell(plate,.006,[(.013,1.674),(.046,1.687),(.079,1.721),(.073,1.678),(.032,1.654),(.012,1.62)])
    shell(metal,.008,[(.024,1.653),(.069,1.677),(.061,1.65),(.023,1.621)])
    for k in range(3):
        z=1.646-k*.007
        shell(black,.011,[(.029,z),(.053,z+.015),(.052,z+.011),(.029,z-.004)])
shield('Cowl',metal,'Head',0,[(1.614,.004,-.092,.005),(1.659,.018,-.096,.016),(1.686,.006,-.1,.009),(1.703,.001,-.098,.003)])

# High folded collar. Each wing has a stiffened dark backing.
for s in (-1,1):
    edge=[(0,1.916),(.073,1.765),(.153,1.801),(.213,1.825),(.161,1.64),(.104,1.567),(0,1.548)]
    def collar(x,z):return .124-.42*abs(x)+.24*(z-1.56)
    for stripe in [[(.102,1.746),(.205,1.817),(.126,1.65),(.164,1.773)],
                   [(.117,1.731),(.154,1.76),(.119,1.676)]]:
        applique('Mantle crown',plate,'Spine2',[(s*x,z) for x,z in stripe],lambda x,z:((x,collar(x,z)-.002,z),None),1)
    for mat,dy in [(stiff,0),(black,.009)]:
        applique('Mantle crown',mat,'Spine2',[(s*x,z) for x,z in edge],lambda x,z:((x,collar(x,z)+dy,z),None),1,reverse=dy>0)
    for points in [[(.006,1.89),(.063,1.755),(.012,1.644),(.038,1.753)],
                   [(.024,1.629),(.083,1.741),(.196,1.814),(.105,1.717)]]:
        applique('Mantle crown',plate,'Spine2',[(s*x,z) for x,z in points],
                 lambda x,z:((x,collar(x,z)+.011,z),None),1,reverse=True)
    rows=[[(s*x,collar(x,z)+dy,z) for x,z in edge] for dy in [0,.009]]
    surface('Mantle crown',black,'Spine2',rows,caps=False,smooth=False)
# Thick wound scarf up to the chin.
for i in range(4):
    rows=[]
    for j in range(13):
        a=j*pi/6
        row=[]
        for k in range(52):
            t=k*pi/26
            r=.139-i*.009+.019*cos(a)+.004*sin(7*t+i)
            row.append((r*cos(t),.018+.86*r*sin(t),1.512+i*.031+.027*sin(a)+.026*sin(t)+.016*cos(2*t+i)+.01*cos(t+i*2)))
        rows.append(row)
    surface('Neck wraps',scarf,'Spine2',rows,caps=False)

# Chest graphics fitted to the weighted surface.
def insignia(pad):
    def project(x,z):
        p,idx=chest(x,z)
        w={}
        for k in parts['TORSO'][1][idx]:
            for b,v in parts['TORSO'][2][k].items():w[b]=w.get(b,0)+v/3
        return (x,p.y-pad,z),w
    return project
# A printed violet yoke across the chest carries the dark bat crest.
yoke=[(0,1.5),(.1,1.5),(.15,1.49),(.168,1.45),(.165,1.4),(.15,1.36),(.115,1.33),(.06,1.305),(0,1.295)]
applique('Breastplate',mark,'Spine2',yoke+[(-x,z) for x,z in yoke[-2:0:-1]],insignia(.006),4)
# Swept chest inlays and interlocking abdominal plates.
for s in (-1,1):
    for mat,pad,points in [
        (black,.012,[(.006,1.32),(.016,1.382),(.072,1.421),(.156,1.439),(.117,1.403),(.073,1.39),(.039,1.342)]),
        (plate,.015,[(.02,1.359),(.033,1.389),(.081,1.414),(.13,1.426),(.068,1.402)]),
        (light,.017,[(.035,1.379),(.073,1.401),(.056,1.387)]),
        (metal,.011,[(.042,1.311),(.095,1.359),(.148,1.386),(.111,1.34)])]:
        applique('Breastplate',mat,'Spine2',[(s*x,z) for x,z in points],insignia(pad))
    for k in range(3):
        z=1.15+.05*k
        points=[(.006,z),(.099,z+.041),(.115,z+.083),(.006,z+.045)]
        applique('Breastplate',metal if k==2 else black,'Spine1',[(s*x,h) for x,h in points],insignia(.009))
        applique('Breastplate',plate,'Spine1',[(s*x,h) for x,h in [(.008,z+.033),(.112,z+.08),(.006,z+.045)]],insignia(.012))

# Utility belt with segmented keeper loops.
loft('Belt',black,'Spine',[(z,w,d,.009) for z,w,d in [(1.085,.126,.105),(1.091,.14,.11),(1.144,.135,.106),(1.15,.124,.1)]],power=.82)
box('Belt',metal,'Spine',(0,-.105,1.118),(.086,.024,.066))
box('Belt',black,'Spine',(0,-.12,1.118),(.057,.009,.023))
for s,side in [(1,'Left'),(-1,'Right')]:
    for x in (.079,.113):
        box('Belt',metal,'Spine',(s*x,-.093+(x-.079)*.93,1.115),(.025,.026,.07))
    box('Belt',metal,'Spine',(s*.14,.013,1.116),(.032,.078,.066))
    # Overlapping deltoid shells wrap from the front to the back of the arm.
    for a,r,m in [(.24,.082,metal),(.172,.095,plate)]:
        rows=[]
        for u,f in [(0,.61),(.22,.92),(.5,1),(.92,.94),(.96,.95),(1,.86)]:
            row=[]
            for j in range(25):
                t=(j-12)*pi/20
                radius=r*f
                row.append((s*(a+.103*u-.038*abs(sin(t))**2),.043+radius*sin(t),1.455+radius*cos(t)))
            rows.append(row)
        surface('Bracers',m,side+'Arm',rows[::-1] if s>0 else rows,False,False)
    arm=side+'ForeArm'
    def barrel(m,a,b,r,q):
        profile=[(s*z,w,w,.035) for z,w in [(a,r*.95),(a+.004,r),(b-.004,q),(b,q*.95)]]
        loft('Bracers',m,arm,sorted(profile),1.459,28,axis='x')
    barrel(black,.457,.694,.072,.059)
    for a,r in [(.457,.083),(.668,.071)]:
        barrel(metal,a,a+.023,r,r)
        barrel(rim,a+.004,a+.009,r+.001,r+.001)
    barrel(black,.69,.716,.066,.056)
    for k in range(12):
        a=2*pi*k/12
        def tube(m,u,v,r):
            sections=[]
            for z,f in [(u,.83),(u+.002,1),(v-.002,1),(v,.83)]:
                radial=.064-.047*(z-.47)
                sections.append([(s*z,.035+radial*cos(a)+r*f*cos(t),1.459+radial*sin(a)+r*f*sin(t)) for t in [i*pi/6 for i in range(12)]])
            if s<0: sections.reverse()
            surface('Bracers',m,arm,sections)
        tube(metal,.476,.674,.013)
        tube(black,.49,.557,.015)
        tube(light,.506,.513,.0155)
        tube(light,.526,.533,.0155)
        tube(rim,.567,.575,.0145)
        tube(rim,.589,.594,.0145)
        for x,r in [(.468,.082),(.68,.071)]:
            drum('Bracers',rim,arm,(s*x,.035+r*cos(a),1.459+r*sin(a)),.005,.009,'x',8)
    # Dorsal fins with a swept cutting edge.
    for k in range(3):
        a=.489+k*.052
        rows=[]
        for z,u,v,w in [(1.52,0,.068,.023),(1.548,0,.05,.014),(1.592-.011*k,-.039,-.036,.001)]:
            rows.append([(s*(a+q),.035+y,z) for q,y in [(u,-w),(v,-w),(v,w),(u,w)]][::s])
        surface('Bracers',metal,arm,rows,smooth=False)
    hand=side+'Hand'
    # Armoured back of the hand, a raised plate over each knuckle and titanium rivets.
    box('Gloves',metal,hand,(s*.766,.039,1.479),(.088,.09,.022))
    box('Gloves',black,hand,(s*.744,.039,1.492),(.04,.07,.008))
    for dx in (.735,.792):
        for dy in (.004,.074):
            drum('Gloves',stud,hand,(s*dx,dy,1.491),.0045,.006,n=8)
    for finger in ['Index','Middle','Ring','Pinky']:
        k=rest[hand+finger+'1'][0]
        box('Gloves',metal,hand,(k.x-s*.004,k.y,k.z+.014),(.026,.019,.012))
        drum('Gloves',stud,hand,(k.x-s*.004,k.y,k.z+.021),.004,.005,n=8)
    for finger in ['Index','Middle','Ring','Pinky','Thumb']:
        for j in range(1,4):
            n=hand+finger+str(j)
            start=rest[n][0]
            vec=start-rest[n[:-1]+'2'][0] if j==3 else rest[n[:-1]+str(j+1)][0]-start
            d=vec.normalized()
            cross=d.cross(Vector((0,0,1))).normalized()
            up=cross.cross(d)
            if j<3:
                # Glove segment under a hinged armour scale.
                rows=[[start+vec*f+cross*r*cos(t)+up*(.002+r*sin(t)) for t in [i*pi/4 for i in range(8)]] for f,r in [(0,.0095),(.1,.0122),(.9,.0115),(1,.0095)]]
                surface('Gloves',black,n,rows)
                rows=[[start+vec*f+cross*r*cos(t)+up*(.003+r*.95*sin(t)) for t in [i*pi/8 for i in range(9)]] for f,r in [(.06,.0138),(.94,.0128)]]
                surface('Gloves',metal,n,rows,closed=False,caps=False,smooth=False)
                continue
            # Long faceted talon hooked toward the palm, flattened into a blade.
            rows=[]
            for f,w,h in [(0,.0098,.011),(.12,.0108,.0124),(.34,.0086,.0112),(.58,.006,.0088),(.8,.0032,.0054),(1,.0003,.0006)]:
                c=start+d*(.126*f)+up*(.004-.057*f**2.2)
                rows.append([c+cross*w*cos(t)+up*h*sin(t) for t in [i*pi/3 for i in range(6)]])
            surface('Gloves',claw,n,rows,smooth=False)

    leg=side+'Leg'
    foot=side+'Foot'
    x=s*.072
    loft('Greaves',leather,leg,[(.104,.047,.058,.023),(.154,.049,.062,.023),(.26,.07,.082,.026),(.34,.078,.083,.023),(.375,.071,.077,.022)],x,24,.78)
    for z,w,d in [(.353,.08,.087),(.138,.057,.068)]:
        loft('Greaves',metal,leg,[(z+a,w*f,d*f,.024) for a,f in [(0,.96),(.004,1),(.029,1),(.033,.97)]],x,24,.78)
    shield('Greaves',metal,leg,x,[(.37,.018,-.058,.015),(.471,.061,-.039,.038),(.523,.054,-.039,.034),(.554,.026,-.045,.016)])
    shield('Greaves',plate,leg,x,[(.435,.017,-.068,.008),(.482,.046,-.064,.017),(.509,.045,-.061,.017),(.528,.031,-.058,.011)])
    shield('Greaves',plate,leg,x,[(.149,.009,-.043,.009),(.307,.056,-.053,.026),(.365,.064,-.051,.032),(.388,.015,-.061,.017)])
    shield('Greaves',metal,leg,x,[(.17,.002,-.054,.005),(.327,.022,-.08,.009),(.36,.009,-.083,.008)])
    for z in (.719,.833):
        loft('Greaves',leather,side+'UpLeg',[(z+h,.075*f,.094*f,-.009) for h,f in [(0,.98),(.002,1),(.019,1),(.021,.98)]],s*.074,24,.85)
    box('Greaves',metal,side+'UpLeg',(s*.142,-.009,.789),(.033,.115,.162))
    for k in range(3):
        box('Greaves',leather,side+'UpLeg',(s*.16,-.009,.745+k*.046),(.012,.097,.038))
    for m,r,dx in [(black,.032,.048),(rim,.026,.056),(light,.018,.065)]:
        drum('Boots',m,foot,(x+s*dx,.02,.105),r,.019,'x')
    # Thick sole and instep. Split the toes at the ball for the crouch.
    def shoe(m,sections):
        rows=[];weights=[]
        for z,w,d,cy in sections:
            row=[]
            for i in range(32):
                def sq(v):return math.copysign(abs(v)**.61,v)
                a=i*pi/16
                y=cy+d*sq(sin(a));row.append((x+w*sq(cos(a)),y,z))
                toe=max(0,min(1,(-y-.09)/.043))
                weights.append({foot:1-toe,side+'ToeBase':toe})
            rows.append(row)
        surface('Boots',m,weights,rows)
    shoe(black,[(-.014,.058,.132,-.055),(-.009,.063,.135,-.055),(.018,.063,.135,-.055),(.024,.058,.132,-.055)])
    shoe(light,[(.018,.062,.134,-.055),(.023,.062,.134,-.055)])
    shoe(leather,[(.023,.063,.136,-.055),(.055,.063,.135,-.055),(.067,.061,.131,-.053),(.079,.057,.107,-.03),(.114,.054,.064,.017),(.145,.052,.06,.022)])
    for j in range(3):
        box('Boots',rim,foot,(x,-.113+j*.024,.08+j*.011),(.08,.024,.008))

rows=[];weights=[]
for j in range(41):
    v=j/40
    row=[]
    for i in range(49):
        u=i/48
        row.append(drape(u,v))
        c=min(5,i//8);h=u*6-c
        depth=min(4,max(0,5*v-.44));k=min(3,int(depth));f=depth-k
        weights.append({f'Mantle{col}Seg{seg}':a*b for col,a in [(c,1-h),(c+1,h)] for seg,b in [(k,1-f),(k+1,f)]})
    rows.append(row)
surface('Cape',silk,weights,rows,False,False)

# Inset chevrons across the back. Reuse the cape grid and its skin weights
# so the trim follows the same folds when the mantle chains swing.
for sign in (-1,1):
    for start,length,width in [(3,12,2),(8,9,1)]:
        trim=[];binding=[]
        for k in (range(21,-1,-1) if sign>0 else range(22)):
            i=24+sign*k
            j=start+length*(1-k/21)**1.65
            band=[]
            for offset in (0,width*(1-.96*k/21)):
                h=int(j+offset)
                f=j+offset-h
                point=Vector(rows[h][i]).lerp(Vector(rows[h+1][i]),f)
                point.y+=.003
                band.append(point)
                w={}
                for index,factor in [(h,1-f),(h+1,f)]:
                    for bone,value in weights[index*49+i].items():
                        w[bone]=w.get(bone,0)+value*factor
                binding.append(w)
            trim.append(band)
        surface('Cape',plate,binding,trim,False,False)

# Reinforced piping down the two outside edges and along the hem.
for indices in ([i*49 for i in range(41)], [i*49+48 for i in range(41)], list(range(1960,2009))):
    bands=[]; binding=[]
    for idx in indices:
        x,y,z=rows[idx//49][idx%49]
        side=idx//49 == 40 and len(indices)==49
        bands.append([(x+(.004*cos(t) if not side else 0), y+.004*sin(t), z+(.004*cos(t) if side else 0)) for t in [k*pi/3 for k in range(6)]])
        binding.extend([weights[idx]]*6)
    surface('Cape',plate,binding,bands)

for name,(vs,fs,ws,ms,sm) in groups.items():
    data=bpy.data.meshes.new(name)
    data.from_pydata(vs,[],fs)
    data.update()
    if name=='Body':
        # Micro-knit for close studio views. The game applies its own fabric shader.
        nt=suit.node_tree
        grain=nt.nodes.new('ShaderNodeTexNoise')
        grain.inputs['Scale'].default_value=380
        grain.inputs['Detail'].default_value=1.5
        grain.location=(-780,-200)
        bump=nt.nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value=.32
        bump.inputs['Distance'].default_value=.001
        bump.location=(-420,-200)
        nt.links.new(grain.outputs['Fac'],bump.inputs['Height'])
        nt.links.new(bump.outputs['Normal'],nt.nodes.get('Principled BSDF').inputs['Normal'])
    if mark in ms:
        uv=data.uv_layers.new(name='UVMap')
        for loop in data.loops:
            x,y,z=data.vertices[loop.vertex_index].co
            uv.data[loop.index].uv=((x+.42*z)*31,(z-.42*x)*31)
    o=link(name,data)
    for mat in dict.fromkeys(ms):data.materials.append(mat)
    for p,m,smooth in zip(data.polygons,ms,sm):
        p.material_index=data.materials.find(m.name)
        p.use_smooth=smooth
    vg={}
    for i,w in enumerate(ws):
        pairs=sorted([(k,v) for k,v in w.items() if k in rest or k.startswith('Mantle')],key=lambda x:-x[1])[:4]
        total=sum(v for k,v in pairs)
        assert total>0,(name,i,w)
        for k,v in pairs:
            if v<1e-6:continue
            if k not in vg:vg[k]=o.vertex_groups.new(name=k)
            vg[k].add([i],v/total,'REPLACE')
    o.parent=rig
    o.modifiers.new('Deform','ARMATURE').object=rig
    o.select_set(True)
bpy.context.view_layer.update()
bpy.ops.export_scene.gltf(filepath=str(models/'prowler.glb'),use_selection=True,export_format='GLB',export_animations=False,export_yup=True,export_cameras=False,export_lights=False,export_skins=True)
# A small studio for reviewing the rig in Blender. Excluded from the GLB.
scene.world=bpy.data.worlds.new('Slate')
scene.world.color=(.028,.031,.047)
scene.world.use_nodes=True
scene.world.node_tree.nodes.get('Background').inputs[0].default_value=(.016,.016,.032,1)
def aim(obj,pos,at):
    obj.location=pos
    obj.rotation_euler=(Vector(at)-Vector(pos)).to_track_quat('-Z','Y').to_euler()
def area(name,pos,color,power,size):
    data=bpy.data.lights.new(name,'AREA')
    data.energy=power; data.shape='DISK'; data.size=size; data.color=color
    aim(link(name,data),pos,(0,0,1.1))
area('Key',(-2,-2.6,3.7),(1,.88,.96),225,2.5)
area('Fill',(1.6,-1.9,2),(.58,.69,1),95,2)
area('Rim',(.7,1.5,2.6),(.75,.52,1),260,1.7)
cam=link('Portrait',bpy.data.cameras.new('Portrait'))
cam.data.type='ORTHO';cam.data.ortho_scale=2.24
aim(cam,(0,-5,.95),(0,0,.95))
scene.camera=cam
scene.render.engine='CYCLES'
scene.cycles.samples=5
scene.cycles.use_denoising=True
scene.render.resolution_x=scene.render.resolution_y=900
scene.render.resolution_percentage=100
scene.view_settings.view_transform='AgX'
bpy.ops.object.select_all(action='DESELECT')
rig.select_set(True)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(assets/'Prowler.blend'))
# Relax the arms for the front, side and rear presentation. The export stays in its bind pose.
for side,sign in [('Left',1),('Right',-1)]:
    b=rig.pose.bones[side+'Arm']
    m=b.matrix.copy()
    b.matrix=Matrix.Translation(m.translation)@Matrix.Rotation(sign*1.42,4,'Y')@Matrix.Translation(-m.translation)@m
bpy.context.view_layer.update()
duplicate=rig.copy()
scene.collection.objects.link(duplicate)
duplicate.location.x=1.44
duplicate.rotation_euler.z=-pi/2
for piece in list(rig.children):
    copy=piece.copy()
    scene.collection.objects.link(copy)
    copy.parent=duplicate
    copy.modifiers[0].object=duplicate
rear=rig.copy()
scene.collection.objects.link(rear)
rear.location.x=2.59
rear.rotation_euler.z=pi
for piece in list(rig.children):
    copy=piece.copy()
    scene.collection.objects.link(copy)
    copy.parent=rear
    copy.modifiers[0].object=rear
aim(cam,(1.295,-5,.95),(1.295,0,.95))
cam.data.ortho_scale=3.94
scene.render.resolution_x=2364
scene.render.resolution_y=1296
scene.cycles.samples=12
scene.render.filepath=str(assets/'Prowler.png')
bpy.ops.render.render(write_still=True)
