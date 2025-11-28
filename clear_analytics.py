import sqlite3

DB_PATH = "analytics.db"

def clear_data():
    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()
    c.execute("DELETE FROM visits")
    conn.commit()
    print("Cleared all data from visits table.")
    conn.close()

if __name__ == "__main__":
    clear_data()
