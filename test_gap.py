css_path = "styles.css"
with open(css_path, "r") as f:
    css = f.read()
import re
new_css = re.sub(r'(\.map-list-matches\s*\{[^}]*text-align:\s*)right(;[^}]*\})', r'\1left\2', css)
new_css = re.sub(r'(\.map-list-matches\s*\{[^}]*font-weight:\s*)500(;[^}]*\})', r'\1700\2', new_css)
with open(css_path, "w") as f:
    f.write(new_css)
