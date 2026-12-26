# 文体と参考例の取得

プロジェクト名と用途を置き換える。用途別の設定がなければ --purpose は省略できる。

```sh
fumiiro context --project writing --purpose blog --markdown "初めて使う人向けの導入記事"
fumiiro profile --project writing --markdown
```

context は検索のためテーマを自分の Worker に送る。過去文書の抜粋を含めたくない場合は profile を使う。認証情報や取得した非公開の原稿はログや公開物に含めない。
