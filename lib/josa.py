"""받침 유무로 조사 '은/는'을 고르는 작은 함수."""


def eun_neun(word):
    """word 뒤에 붙일 조사('은' 또는 '는')를 돌려줍니다. 한글로 끝나지 않으면 '은(는)'."""
    word = (word or "").rstrip()
    if not word:
        return "은(는)"
    code = ord(word[-1])
    if 0xAC00 <= code <= 0xD7A3:  # 한글 음절
        return "은" if (code - 0xAC00) % 28 else "는"
    return "은(는)"


def with_eun_neun(word):
    return word + eun_neun(word)
