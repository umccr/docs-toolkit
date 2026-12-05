# Preview a site

A preview builds the site as you write, and shows each change a moment after you save it. It is the same site the
pipeline publishes, with the same checks, so a page that previews cleanly publishes cleanly.

## What a preview shows

The preview runs on your computer only. It has no sign-in, so the account menu and the chat panel, which need one,
are not there; everything else is. Search works once the site is built: the index is written with the site.

!!! note "One site at a time"
    The toolkit builds one site per run. To preview two sites, run two previews from two copies of the toolkit, or
    stop one before starting the other.

## When something looks wrong

Look at the same page on docs.umccr.org. If it looks wrong there too, the page needs a change; if it looks right
there, the preview is ahead of the published site, or behind it. A page that looks different on a phone is worth a
look at a narrow window: the navigation moves into a drawer below desktop width, and "On this page" moves into the
drawer on a phone.

| Width | Navigation | On this page |
| --- | --- | --- |
| Desktop, 1220 pixels and over | beside the page | beside the page |
| Tablet, 960 to 1220 pixels | in the drawer | beside the page |
| Phone, under 960 pixels | in the drawer | in the drawer, under the page's link |
