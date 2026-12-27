import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Icons,
} from "@wealthfolio/ui";
export interface CancelConfirmationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  title?: string;
  description?: string;
}

export function CancelConfirmationDialog({
  open,
  onOpenChange,
  onConfirm,
  title,
  description,
}: CancelConfirmationDialogProps) {
  const resolvedTitle = title ?? "Cancel Import?";
  const resolvedDescription = description ?? "Are you sure you want to cancel? All progress will be lost and you'll need to start over.";

  const handleConfirm = () => {
    onOpenChange(false);
    onConfirm();
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <Icons.AlertTriangle className="text-warning h-5 w-5" />
            {resolvedTitle}
          </AlertDialogTitle>
          <AlertDialogDescription>{resolvedDescription}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Continue Importing</AlertDialogCancel>
          <Button variant="destructive" onClick={handleConfirm}>
            <Icons.X className="me-2 h-4 w-4" />
            Cancel Import
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
