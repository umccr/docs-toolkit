// Material for MkDocs' storage helpers, which its bundle and material-palette.js read. Material 9.7.7 writes them
// inline (partials/javascripts/base.html); the theme loads them from this file instead, so pages carry no inline
// script. The code is Material's, except that the scope comes from the script element's data-md-scope.
__md_scope=new URL(document.currentScript.dataset.mdScope,location),__md_hash=e=>[...e].reduce(((e,_)=>(e<<5)-e+_.charCodeAt(0)),0),__md_get=(e,_=localStorage,t=__md_scope)=>JSON.parse(_.getItem(t.pathname+"."+e)),__md_set=(e,_,t=localStorage,a=__md_scope)=>{try{t.setItem(a.pathname+"."+e,JSON.stringify(_))}catch(e){}}
