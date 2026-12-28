import { ExpenseFormBase } from './expense-form-base.js';

class EditExpenseView extends ExpenseFormBase {
  get isEditMode() {
    return true;
  }
}

customElements.define('edit-expense-view', EditExpenseView);
