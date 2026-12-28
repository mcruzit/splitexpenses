import { ExpenseFormBase } from './expense-form-base.js';

class AddExpenseView extends ExpenseFormBase {
  get isEditMode() {
    return false;
  }
}

customElements.define('add-expense-view', AddExpenseView);
