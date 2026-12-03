# Staff Import Template

## Excel File Format

The staff import feature allows super admins to bulk upload staff members from an Excel file (.xlsx, .xls) or CSV file.

### Required Columns

Your Excel file must have the following columns in the **first row** (header):

| Column Name | Required | Description | Example |
|-------------|----------|-------------|---------|
| staff_no | Yes | Unique staff number | STAFF001 |
| name | Yes | Full name of the staff member | John Doe |
| email | Yes | Valid email address (must be unique) | john.doe@university.edu |
| title | No | Academic or professional title | Dr, Prof, Mr, Mrs |
| unit | Yes | Unit name or unit code | Computer Science, CS |
| role | Yes | User role in the system | admin, unit_head, staff |
| position | No | Leadership position | HOD, Dean, VC, DVC, Registrar, Bursar, Director |

### Valid Values

**Role** (required - choose one):
- `admin` - Administrator (can manage units within their scope)
- `unit_head` - Head of a unit
- `staff` - Regular staff member

**Position** (optional - choose one or leave blank):
- `HOD` - Head of Department
- `Dean` - Dean of Faculty
- `VC` - Vice-Chancellor
- `DVC` - Deputy Vice-Chancellor
- `Registrar` - University Registrar
- `Bursar` - University Bursar
- `Director` - Director

### Sample Data

```
staff_no | name | email | title | unit | role | position
STAFF001 | John Doe | john.doe@uni.edu | Dr | Computer Science | staff | HOD
STAFF002 | Jane Smith | jane.smith@uni.edu | Prof | Mathematics | unit_head | 
STAFF003 | Bob Johnson | bob.j@uni.edu | Mr | Physics | staff | 
ADMIN001 | Alice Brown | alice.b@uni.edu | Prof | Science Faculty | admin | Dean
```

## Import Process

1. **Navigate to People Page** - Go to the Super Admin panel > People section
2. **Click "Import from Excel"** - Opens the import dialog
3. **Choose File** - Select your Excel/CSV file
4. **Preview Data** - Review the data that will be imported
5. **Confirm Import** - Click "Confirm Import" to process

## Validation Rules

The system will validate each row:

- **Staff Number**: Must be unique across all users
- **Email**: Must be valid format and unique
- **Unit**: Must exist in the system (matches by name or code)
- **Role**: Must be one of the valid values
- **Position**: Must be one of the valid values or blank

## Default Password

Upon import, each user's password is automatically set to their **staff number**. Users should change this on first login.

## Error Handling

If any row fails validation:
- The error will be displayed with the row number
- Other valid rows will still be imported
- You can download the error report and fix issues before re-importing

## Tips

- Use the unit's exact name or code as it appears in the system
- Leave position blank if the staff member has no leadership role
- Ensure email addresses are unique before importing
- Keep staff numbers consistent with your institutional format
- The title field is optional but recommended for proper display

## Example Excel Template

Create an Excel file with these headers in the first row:

```
staff_no    name    email    title    unit    role    position
```

Then fill in your data in subsequent rows. Save as .xlsx or .csv and upload through the People page.
