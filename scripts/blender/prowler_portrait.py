"""Render a posed study from the exported Blender master without changing its bind pose."""
import bpy
from pathlib import Path
from mathutils import Matrix,Vector

assets=Path(__file__).resolve().parents[2]/'production/models'
bpy.ops.wm.open_mainfile(filepath=str(assets/'Prowler.blend'))
scene=bpy.context.scene
rig=bpy.data.objects['Prowler']
cam=scene.camera

def aim(obj,p,target):
    obj.location=p
    obj.rotation_euler=(Vector(target)-Vector(p)).to_track_quat('-Z','Y').to_euler()

def rotate(name,rotation):
    bone=rig.pose.bones[name]
    m=rotation @ bone.bone.matrix_local
    m.translation=bone.matrix.translation
    bone.matrix=m
    bpy.context.view_layer.update()

def point(name,axis,target):
    rotate(name,Vector(axis).rotation_difference(Vector(target)).to_matrix().to_4x4())

def rx(angle): return Matrix.Rotation(angle,4,'X')
def rz(angle): return Matrix.Rotation(angle,4,'Z')

rig.location.z=-.698
bpy.context.view_layer.update()
rotate('Spine',rx(.84))
rotate('Spine1',rx(1.08))
rotate('Spine2',rx(.99))
rotate('Neck',rx(1.31))
rotate('Head',rz(.25) @ rx(.08))
for side,s in [('Left',1),('Right',-1)]:
    front=s==1
    point(side+'UpLeg',(0,0,-1),(.77,-.50,.395) if front else (-.82,-.42,-.174))
    point(side+'Leg',(0,0,-1),(-.29,.05,-.96) if front else (-.18,.96,-.258))
    rotate(side+'Foot',rz(.49 if front else -.56))
    point(side+'Arm',(s,0,0),(.54,-.21,-.815) if front else (-.87,.46,.17))
    point(side+'ForeArm',(s,0,0),(-.20,-.46,-.87) if front else (-.88,-.31,-.41))
    rotate(side+'Hand',rz(-1.55 if front else .89) @ Matrix.Rotation(s*.43,4,'Y'))
    for j,finger in enumerate(['Index','Middle','Ring','Pinky']):
        bone=rig.pose.bones[side+'Hand'+finger+'1']
        m=bone.matrix.copy()
        pivot=Matrix.Translation(m.translation)
        bone.matrix=pivot @ rz(s*(j-1.5)*.25) @ pivot.inverted() @ m
        bpy.context.view_layer.update()
for i in range(7):
    for j in range(5):
        rotate(f'Mantle{i}Seg{j}',rz(-.59) @ rx(1.18+.112*j+.049*i))
# Place the floor at the supporting boot.
deps=bpy.context.evaluated_depsgraph_get()
boot=bpy.data.objects['Boots'].evaluated_get(deps)
floor=min((boot.matrix_world @ v.co).z for v in boot.data.vertices)
bpy.ops.mesh.primitive_plane_add(size=60,location=(0,0,floor))
ground=bpy.context.object
mat=bpy.data.materials.new('Wet slate')
mat.use_nodes=True
bsdf=mat.node_tree.nodes.get('Principled BSDF')
bsdf.inputs['Base Color'].default_value=(.009,.008,.022,1)
bsdf.inputs['Roughness'].default_value=.33
ground.data.materials.append(mat)
for name,p,col,energy,size in [
    ('Key',(-1.3,-1.7,2.5),(.88,.77,1),98,1.2),
    ('Fill',(1.7,-1.7,1),(.41,.48,1),46,1.4),
    ('Rim',(.4,1,1.8),(.65,.14,1),200,1.1)]:
    lamp=bpy.data.objects[name]
    aim(lamp,p,(0,-.2,.52))
    lamp.data.color=col
    lamp.data.energy=energy
    lamp.data.size=size
for side in ['Left','Right']:
    p=rig.pose.bones[side+'ForeArm'].matrix.translation
    bpy.ops.object.light_add(type='POINT',location=rig.matrix_world@p+Vector((0,-.105,-.07)))
    lamp=bpy.context.object
    lamp.data.color=(.54,.006,1)
    lamp.data.energy=1.8
    lamp.data.shadow_soft_size=.07
cam.data.type='PERSP'
cam.data.lens=42
aim(cam,(.73,-2.60,.53),(0,-.18,.51))
scene.render.resolution_x=960
scene.render.resolution_y=600
scene.cycles.samples=4
scene.render.filepath=str(assets/'Prowler-hunt.png')
bpy.ops.render.render(write_still=True)
