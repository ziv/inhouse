import type { JSX } from '@solidjs/web'

/**
 * A question that has to be answered before anything happens. Cancel is the
 * button that has focus, so Return and Escape both leave things as they are.
 */
export function ConfirmDialog(props: {
  title: string
  /** What the button that goes ahead says, e.g. "Delete answers and save". */
  confirm: string
  /** How the button that goes ahead looks. It deletes something unless told otherwise. */
  tone?: 'danger' | 'primary'
  onConfirm: () => void
  onCancel: () => void
  children: JSX.Element
}) {
  const open = (dialog: HTMLDialogElement): void => {
    // A dialog can only be shown once it is in the page, which it is not yet here.
    setTimeout(() => {
      if (dialog.isConnected && !dialog.open) dialog.showModal()
    })
  }
  return (
    <dialog
      class="dialog"
      ref={open}
      onCancel={(event) => {
        event.preventDefault()
        props.onCancel()
      }}
    >
      <h2>{props.title}</h2>
      <div class="dialog__body">{props.children}</div>
      <div class="actions">
        <button class="button" autofocus onClick={() => props.onCancel()}>
          Cancel
        </button>
        <button
          class={props.tone === 'primary' ? 'button button--primary' : 'button button--danger'}
          onClick={() => props.onConfirm()}
        >
          {props.confirm}
        </button>
      </div>
    </dialog>
  )
}
