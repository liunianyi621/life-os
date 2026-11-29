import {Schema, Node} from 'prosemirror-model';
import {EditorState, Plugin} from 'prosemirror-state';
import {EditorView} from 'prosemirror-view';
import {baseKeymap, chainCommands, setBlockType, splitBlockAs} from 'prosemirror-commands';
import {wrapInList, splitListItem, liftListItem} from 'prosemirror-schema-list';
import {history, undo, redo} from 'prosemirror-history';
import {keymap} from 'prosemirror-keymap';

const schema = new Schema({nodes:{
  doc:{content:'block+'},
  paragraph:{group:'block', content:'inline*', parseDOM:[{tag:'p'}], toDOM:()=>['p',0]},
  heading:{group:'block', content:'inline*', attrs:{level:{default:2}},
    parseDOM:[1,2,3].map(level=>({tag:'h'+level,attrs:{level}})), toDOM:node=>['h'+node.attrs.level,0]},
  bullet_list:{group:'block', content:'list_item+', parseDOM:[{tag:'ul'}], toDOM:()=>['ul',0]},
  list_item:{content:'paragraph (paragraph | bullet_list)*', defining:true, parseDOM:[{tag:'li'}], toDOM:()=>['li',0]},
  todo:{group:'block', content:'inline*', attrs:{checked:{default:false},inboxId:{default:null}},
    parseDOM:[{tag:'p[data-note-todo]',priority:60,getAttrs:dom=>({checked:dom.dataset.noteTodo==='true'})}],
    toDOM:node=>['p',{'data-note-todo':String(node.attrs.checked)},0]},
  workbench_task:{group:'block', atom:true, attrs:{id:{}}, toDOM:()=>['p']},
  hard_break:{inline:true, group:'inline', selectable:false, parseDOM:[{tag:'br'}], toDOM:()=>['br']},
  text:{group:'inline'}
}});
const {paragraph, heading, todo, bullet_list:bullets, list_item:item, hard_break:lineBreak}=schema.nodes;
const splitTodo=splitBlockAs(node=>node.type===todo?{type:todo,attrs:{checked:false,inboxId:null}}:null);
function enter(state, dispatch, view) {
  const parent=state.selection.$from.parent;
  if(parent.type!==todo)return false;
  return (parent.content.size?splitTodo:setBlockType(paragraph))(state,dispatch,view);
}

function checkbox(label) {
  const button=document.createElement('button');
  button.type='button';button.className='notebook-check';button.setAttribute('aria-label',label);
  return button;
}
function todoView(node,view,getPos) {
  const dom=document.createElement('div'),contentDOM=document.createElement('div');
  const button=checkbox('勾选待办');button.contentEditable='false';
  dom.className='notebook-todo';dom.append(button,contentDOM);
  function update(next) {
    if(next.type!==todo)return false;
    node=next;
    button.setAttribute('aria-pressed',String(node.attrs.checked));
    return true;
  }
  update(node);
  button.addEventListener('mousedown',event=>event.preventDefault());
  button.addEventListener('click',()=>{
    const pos=getPos();
    if(typeof pos==='number')view.dispatch(view.state.tr.setNodeMarkup(pos,null,{...node.attrs,checked:!node.attrs.checked}));
  });
  return {dom,contentDOM,update,stopEvent:event=>button.contains(event.target)};
}

export function mount(target,{doc,onChange,legacyView,validDocument}) {
  const documentNode=Node.fromJSON(schema,doc);
  documentNode.check();
  const view=new EditorView(target,{
    state:EditorState.create({doc:documentNode,plugins:[
      history(),
      new Plugin({filterTransaction:tr=>!tr.docChanged||validDocument(tr.doc.toJSON())}),
      keymap({
        Enter:chainCommands(enter,splitListItem(item),liftListItem(item)),
        'Shift-Enter':(state,dispatch)=>{dispatch?.(state.tr.replaceSelectionWith(lineBreak.create()).scrollIntoView());return true;},
        'Mod-z':undo,'Mod-Shift-z':redo,'Mod-y':redo
      }),
      keymap(baseKeymap)
    ]}),
    attributes:{role:'textbox','aria-label':'项目笔记','aria-multiline':'true'},
    nodeViews:{todo:todoView,workbench_task:node=>legacyView(node.attrs.id)},
    dispatchTransaction(transaction){
      const next=this.state.apply(transaction);
      if(next===this.state)return;
      const changed=!next.doc.eq(this.state.doc);
      this.updateState(next);
      if(changed)onChange(next.doc.toJSON());
    }
  });
  return {
    destroy:()=>view.destroy(),
    caret:()=>view.coordsAtPos(view.state.selection.head),
    command(name){
      const current=view.state.selection.$from.parent;
      const action=name==='undo'?undo:name==='bullets'?chainCommands(liftListItem(item),wrapInList(bullets)):
        name==='todo'?(current.type===todo?setBlockType(paragraph):setBlockType(todo)):
        name==='heading'?(current.type===heading&&current.attrs.level===3?setBlockType(paragraph):
          setBlockType(heading,{level:current.type===heading?current.attrs.level+1:1})):setBlockType(paragraph);
      view.focus();
      action(view.state,view.dispatch,view);
    }
  };
}
