# Callouts

A callout sets a note apart from the text, in a colour for its kind. This page writes them as MkDocs does, with
`!!!`, and `???` for one that folds; [the next page](callouts-directives.md) writes them as Starlight does.

## Every kind

!!! note
    A note: something worth knowing.

!!! info
    Information, in the same colour as a note.

!!! abstract
    A summary of what follows.

!!! tip
    A tip: an easier way to do something.

!!! success
    It worked.

!!! question
    A question, and its answer.

!!! warning
    A warning: something that could go wrong.

!!! failure
    It did not work.

!!! danger
    Danger: something that cannot be undone.

!!! bug
    A known bug.

!!! example
    An example of a callout.

!!! quote
    A quotation, set apart.

## Titles

!!! warning "Before you push"
    A callout with its own title, and two paragraphs.

    The second paragraph sits below the first.

!!! note ""
    A callout with no title at all.

## Folded

??? info "Folded detail"
    Hidden until it is opened.

???+ success "Open detail"
    Shown until it is closed.

## With more inside

!!! tip "A list and a command"
    Steps inside a callout:

    1. Install the toolkit.
    2. Run a check:

        ```sh
        pnpm umccr-docs check
        ```

!!! note "A callout inside a callout"
    The outer one.

    !!! warning
        The inner one.

- A list item with a callout in it:

    !!! tip
        Inside the list item.
