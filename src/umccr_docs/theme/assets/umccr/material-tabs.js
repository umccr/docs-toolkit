// Material for MkDocs' script after a page's content (partials/javascripts/content.html), which it writes inline:
// it opens the content tab a link's #anchor names. Material 9.7.7's code, as it is.
var target=document.getElementById(location.hash.slice(1));target&&target.name&&(target.checked=target.name.startsWith("__tabbed_"))
