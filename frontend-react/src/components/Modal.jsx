import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react';

import { createPortal } from 'react-dom';

const SetDialog = createContext(null);

// A native modal makes the rest of the page inert, including its notifications.
export function ModalProvider({ children, notifications }) {
    const [dialog, setDialog] = useState(null);
    return (
        <SetDialog.Provider value={setDialog}>
            {children}
            {createPortal(notifications, dialog ?? document.body)}
        </SetDialog.Provider>
    );
}

// The browser keeps keyboard focus inside an open dialog and restores it on close.
export default function Modal({ label, onClose, children }) {
    const ref = useRef(null);
    const setDialog = useContext(SetDialog);
    useLayoutEffect(() => {
        const dialog = ref.current;
        const overflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        dialog.showModal();
        setDialog(dialog);
        return () => {
            dialog.close();
            setDialog(null);
            document.body.style.overflow = overflow;
        };
    }, [setDialog]);
    return (
        <dialog
            ref={ref}
            aria-label={label}
            className="bg-transparent text-ink backdrop:bg-transparent"
            onCancel={(event) => {
                event.preventDefault();
                onClose();
            }}
        >
            {children}
        </dialog>
    );
}
